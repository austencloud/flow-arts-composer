import { Color, Vector2, Vector3 } from "three";
import {
  WINTER_KEY_DIRECTION,
  winterLodgeFacadeCentre,
  winterLodgeFacing,
  winterPathStart,
} from "./winter-pond-layout";

/**
 * The warm light the snow and the ice both read: the long panes the lodge's
 * glazing throws across the ground, the trodden path, and the sparkle where
 * light grazes the snow. One uniform set, shared by every ground material, so
 * the ice and the snow agree on where the light falls.
 */
export interface WinterGroundLightUniforms {
  uLodgeOrigin: { value: Vector2 };
  uLodgeFacing: { value: Vector2 };
  uSpillColor: { value: Color };
  uSpillStrength: { value: number };
  uPathStart: { value: Vector2 };
  uIceRim: { value: number };
  uKeyDirection: { value: Vector3 };
  uKeyColor: { value: Color };
  uFirePositions: { value: Vector3[] };
  uFireColor: { value: Color };
  uFireStrength: { value: number };
}

export const WINTER_SPILL_COLOR = "#ffae62";
export const WINTER_KEY_COLOR = "#ffc08a";
export const WINTER_FIRE_COLOR = "#ff8a3c";

export function createWinterGroundLightUniforms(): WinterGroundLightUniforms {
  const [ox, oz] = winterLodgeFacadeCentre();
  const [fx, fz] = winterLodgeFacing();
  const [px, pz] = winterPathStart();
  return {
    uLodgeOrigin: { value: new Vector2(ox, oz) },
    uLodgeFacing: { value: new Vector2(fx, fz) },
    uSpillColor: { value: new Color(WINTER_SPILL_COLOR) },
    uSpillStrength: { value: 1 },
    uPathStart: { value: new Vector2(px, pz) },
    uIceRim: { value: 4.5 },
    uKeyDirection: { value: WINTER_KEY_DIRECTION.clone() },
    uKeyColor: { value: new Color(WINTER_KEY_COLOR) },
    uFirePositions: { value: [new Vector3(), new Vector3()] },
    uFireColor: { value: new Color(WINTER_FIRE_COLOR) },
    uFireStrength: { value: 1 },
  };
}

/** Declarations and functions, for any fragment shader in world space. */
export const WINTER_GROUND_LIGHT_GLSL = /* glsl */ `
  uniform vec2 uLodgeOrigin;
  uniform vec2 uLodgeFacing;
  uniform vec3 uSpillColor;
  uniform float uSpillStrength;
  uniform vec2 uPathStart;
  uniform float uIceRim;
  uniform vec3 uKeyDirection;
  uniform vec3 uKeyColor;
  uniform vec3 uFirePositions[2];
  uniform vec3 uFireColor;
  uniform float uFireStrength;

  float winterHash(vec3 p) {
    p = fract(p * vec3(0.1031, 0.1030, 0.0973));
    p += dot(p, p.yxz + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  /** Light through the lodge's glazing, laid out across the ground. */
  float winterWindowSpill(vec2 p) {
    vec2 d = p - uLodgeOrigin;
    float v = dot(d, uLodgeFacing);
    vec2 side = vec2(-uLodgeFacing.y, uLodgeFacing.x);
    float u = dot(d, side);
    float spread = 1.0 + max(v, 0.0) * 0.16;
    float uu = u / spread;
    float inside = 1.0 - smoothstep(10.0, 12.5, abs(uu));
    float pane = fract(uu * 0.5 + 0.5);
    float mullion = smoothstep(0.0, 0.07 + v * 0.002, pane)
      * (1.0 - smoothstep(0.93 - v * 0.002, 1.0, pane));
    // The facade crossbeam at 3 m throws a band where the low panes end.
    float beam = 1.0 - 0.55 * smoothstep(0.35, 0.0, abs(v - 4.2) / spread);
    float fall = exp(-max(v, 0.0) / 10.5) * smoothstep(0.3, 1.6, v);
    return inside * mullion * beam * fall;
  }

  /** The trodden path from the lodge door to the pond, outside the ice. */
  float winterPath(vec2 p) {
    vec2 a = uPathStart;
    vec2 ab = -a;
    float t = clamp(dot(p - a, ab) / dot(ab, ab), 0.0, 1.0);
    vec2 c = a + ab * t;
    float wobble = sin(t * 23.0) * 0.18 + sin(t * 7.0) * 0.3;
    float d = length(p - c) - wobble * 0.3;
    float band = 1.0 - smoothstep(0.55, 1.05, abs(d));
    return band * smoothstep(uIceRim + 0.6, uIceRim + 1.6, length(p));
  }

  /** Warm pools round the fire baskets, on the snow and the ice. */
  vec3 winterFireGlow(vec3 wp) {
    vec3 sum = vec3(0.0);
    for (int i = 0; i < 2; i++) {
      float d = length(wp.xz - uFirePositions[i].xz);
      sum += uFireColor * exp(-d * d / 7.5);
    }
    return sum * uFireStrength;
  }
`;

/**
 * Patch a ground MeshStandardMaterial (snow) with the shared warm light,
 * the path, blue hollows and the sparkle.
 */
export const WINTER_SNOW_FRAGMENT_COLOR = /* glsl */ `
  #include <color_fragment>
  {
    float path = winterPath(vWinterWorld.xz);
    // Trodden snow: compacted, a shade darker and greyer, with boot prints.
    float prints = winterHash(floor(vec3(vWinterWorld.x * 2.6, 0.0, vWinterWorld.z * 2.6)));
    diffuseColor.rgb *= mix(1.0, 0.78 + 0.08 * prints, path);
    // Hollows turn a cooler blue.
    float upness = clamp(vWinterNormal.y, 0.0, 1.0);
    diffuseColor.rgb *= mix(vec3(0.72, 0.8, 0.98), vec3(1.0), smoothstep(0.82, 0.99, upness));
  }
`;

export const WINTER_SNOW_FRAGMENT_EMISSIVE = /* glsl */ `
  #include <emissivemap_fragment>
  {
    float spill = winterWindowSpill(vWinterWorld.xz) * uSpillStrength;
    totalEmissiveRadiance += diffuseColor.rgb * uSpillColor * spill * 0.55;
    totalEmissiveRadiance += diffuseColor.rgb * winterFireGlow(vWinterWorld) * 0.32;
  }
`;

export const WINTER_SNOW_FRAGMENT_SPARKLE = /* glsl */ `
  {
    vec3 cell = floor(vWinterWorld * 26.0);
    float seedA = winterHash(cell);
    vec3 eye = normalize(cameraPosition - vWinterWorld);
    float facet = winterHash(cell + floor(eye * 9.0) * 17.0);
    float glint = step(0.986, seedA) * step(0.55, facet);
    float lit = dot(reflectedLight.directDiffuse, vec3(0.33)) * 3.0
      + winterWindowSpill(vWinterWorld.xz) * uSpillStrength * 0.9
      + dot(winterFireGlow(vWinterWorld), vec3(0.33)) * 0.8;
    outgoingLight += vec3(1.0, 0.93, 0.82) * glint * clamp(lit, 0.0, 1.6) * 1.4;
  }
  #include <opaque_fragment>
`;
