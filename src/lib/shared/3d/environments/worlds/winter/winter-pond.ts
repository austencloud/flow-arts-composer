import {
  CircleGeometry,
  Color,
  Group,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  PlaneGeometry,
  RepeatWrapping,
  Texture,
  Vector3,
  type Object3D,
} from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import {
  WINTER_GROUND_LIGHT_GLSL,
  type WinterGroundLightUniforms,
} from "./winter-ground-light";
import { WINTER_WORLD_VARYINGS_VERTEX } from "./winter-snow-material";
import { WINTER_ICE_TOP } from "./winter-pond-layout";

/**
 * The stage: a round sheet of swept ice. Dark and glassy, frost at its edge,
 * hairline cracks, skate scratches and trapped bubbles from one tiling detail
 * map laid in world metres, so the pattern keeps its size as the pond grows.
 *
 * The payoff is its reflection of the lodge windows, the fire baskets and the
 * performer's light trails. On the high tier a mirror pass renders the scene
 * once more, from below, into a small target the ice blurs into soft streaks.
 * Lower tiers reflect the sky and the warm lights analytically, so the warm
 * streaks still lie on the ice; the trails then do not reflect.
 */

/** Metres of ice one detail tile covers. */
export const WINTER_ICE_DETAIL_TILE = 9;
/** The ice reaches this far under the snowbank. */
export const WINTER_ICE_UNDERLAP = 0.35;

export interface WinterPond {
  object: Group;
  /** The mirror pass, or null on the tiers without one. */
  mirror: Reflector | null;
  setGroundY(groundY: number): void;
  setRim(rimRadius: number): void;
  setVisible(visible: boolean): void;
  dispose(): void;
}

export interface WinterPondOptions {
  groundY: number;
  rimRadius: number;
  detail: Texture;
  mirror: boolean;
  mirrorResolution?: number;
  uniforms: WinterGroundLightUniforms;
  skyTop: Color;
  skyHorizon: Color;
}

const FRAGMENT_PARS = /* glsl */ `
  varying vec3 vWinterWorld;
  varying vec3 vWinterNormal;
  uniform sampler2D uIceDetail;
  uniform sampler2D uMirror;
  uniform mat4 uMirrorMatrix;
  uniform float uMirrorOn;
  uniform vec3 uSkyTop;
  uniform vec3 uSkyHorizon;
  ${WINTER_GROUND_LIGHT_GLSL}

  vec3 iceDetail(vec2 p) {
    vec3 a = texture2D(uIceDetail, p / ${WINTER_ICE_DETAIL_TILE.toFixed(1)}).rgb;
    // A second, turned and larger read breaks the tile's repeat.
    vec2 q = mat2(0.8, -0.6, 0.6, 0.8) * p / 13.7 + 0.37;
    vec3 b = texture2D(uIceDetail, q).rgb;
    return max(a, b * vec3(0.55, 0.7, 0.6));
  }
`;

const FRAGMENT_COLOR = /* glsl */ `
  #include <color_fragment>
  vec3 iceD = iceDetail(vWinterWorld.xz);
  float iceR = length(vWinterWorld.xz);
  float iceEdge = uIceRim - iceR;
  // Frost creeps in from the bank, ragged, a constant width in metres.
  float frostNoise = iceD.b * 0.9 + texture2D(uIceDetail, vWinterWorld.xz / 3.1).b * 0.6;
  float iceFrost = 1.0 - smoothstep(0.15, 1.1 + frostNoise * 0.9, iceEdge);
  float iceMarks = max(iceD.r * 0.35, iceD.g * 0.6);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.7, 0.8), iceMarks * 0.4);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.58, 0.7), iceD.b * 0.35);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.78, 0.84, 0.92), iceFrost);
`;

const FRAGMENT_ROUGHNESS = /* glsl */ `
  #include <roughnessmap_fragment>
  roughnessFactor = clamp(roughnessFactor + iceMarks * 0.35 + iceFrost * 0.7, 0.0, 1.0);
`;

const FRAGMENT_OUTPUT = /* glsl */ `
  {
    vec3 eye = normalize(cameraPosition - vWinterWorld);
    float cosT = clamp(eye.y, 0.0, 1.0);
    float fresnel = 0.03 + 0.97 * pow(1.0 - cosT, 5.0);
    fresnel = clamp(0.1 + fresnel * 0.85, 0.0, 1.0);
    float glassy = (1.0 - iceFrost) * (1.0 - iceMarks * 0.6);
    // Scratches bend the mirror a little.
    vec2 bend = (iceD.rg - 0.15) * 0.012;
    vec3 reflected;
    if (uMirrorOn > 0.5) {
      vec4 proj = uMirrorMatrix * vec4(vWinterWorld, 1.0);
      vec2 uv = proj.xy / proj.w + bend;
      float s = 0.0075;
      reflected = texture2D(uMirror, uv).rgb * 0.3;
      reflected += texture2D(uMirror, uv + vec2(0.0, s)).rgb * 0.2;
      reflected += texture2D(uMirror, uv - vec2(0.0, s)).rgb * 0.2;
      reflected += texture2D(uMirror, uv + vec2(s * 0.6, s * 2.2)).rgb * 0.15;
      reflected += texture2D(uMirror, uv - vec2(s * 0.6, s * 2.2)).rgb * 0.15;
      // Dark water under the ice swallows most of what it mirrors; the bright
      // things (windows, flames, trails) still come through.
      reflected = reflected * 0.42 + max(reflected - 0.55, 0.0) * 0.9;
    } else {
      vec3 r = reflect(-eye, vec3(0.0, 1.0, 0.0));
      reflected = mix(uSkyHorizon, uSkyTop, smoothstep(0.0, 0.5, r.y));
      // Warm streaks from the fires, stretched toward the viewer.
      for (int i = 0; i < 2; i++) {
        vec3 src = uFirePositions[i] + vec3(0.0, 1.2, 0.0);
        vec3 toS = normalize(src - vWinterWorld);
        vec3 mirrored = vec3(toS.x, -toS.y, toS.z);
        float dh = 1.0 - dot(normalize(mirrored.xz), normalize(-eye.xz));
        float dv = abs(mirrored.y - (-eye.y));
        reflected += uFireColor * uFireStrength * 1.6
          * exp(-dh * 900.0) * exp(-dv * dv * 90.0);
      }
      // The lit glazing, as a broad warm band on the far side of the ice.
      vec2 toL = normalize(uLodgeOrigin - vWinterWorld.xz);
      float lodgeAlign = max(dot(toL, normalize(-eye.xz)), 0.0);
      reflected += uSpillColor * pow(lodgeAlign, 60.0) * 0.5 * uSpillStrength;
    }
    outgoingLight = mix(outgoingLight, reflected, fresnel * glassy);
    // The window light and the fires land on the ice too, mostly on the frost.
    float spill = winterWindowSpill(vWinterWorld.xz) * uSpillStrength;
    outgoingLight += diffuseColor.rgb * (uSpillColor * spill * 0.4 + winterFireGlow(vWinterWorld) * 0.25);
  }
  #include <opaque_fragment>
`;

export function createWinterPond(options: WinterPondOptions): WinterPond {
  const object = new Group();
  object.name = "winter-pond";
  let groundY = options.groundY;
  let rim = options.rimRadius;

  const detail = options.detail;
  detail.colorSpace = NoColorSpace;
  detail.wrapS = RepeatWrapping;
  detail.wrapT = RepeatWrapping;
  detail.anisotropy = 8;

  const mirrorMatrix = new Matrix4();
  const iceUniforms = {
    uIceDetail: { value: detail },
    uMirror: { value: null as Texture | null },
    uMirrorMatrix: { value: mirrorMatrix },
    uMirrorOn: { value: options.mirror ? 1 : 0 },
    uSkyTop: { value: options.skyTop.clone() },
    uSkyHorizon: { value: options.skyHorizon.clone() },
  };

  const material = new MeshStandardMaterial({
    name: "Winter pond ice",
    color: new Color("#1b2633"),
    // Not a mirror finish for the lights: a broad, dim glint from the warm
    // key instead of a sun-like streak. The reflection itself is the mirror.
    roughness: 0.32,
    metalness: 0,
  });
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, options.uniforms, iceUniforms);
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        "#include <common>\nvarying vec3 vWinterWorld;\nvarying vec3 vWinterNormal;"
      )
      .replace("#include <project_vertex>", WINTER_WORLD_VARYINGS_VERTEX);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${FRAGMENT_PARS}`)
      .replace("#include <color_fragment>", FRAGMENT_COLOR)
      .replace("#include <roughnessmap_fragment>", FRAGMENT_ROUGHNESS)
      // The key's glint is a warm sheen, not a sun on water.
      .replace(
        "#include <lights_fragment_end>",
        /* glsl */ `#include <lights_fragment_end>
  reflectedLight.directSpecular *= 0.3;`
      )
      .replace("#include <opaque_fragment>", FRAGMENT_OUTPUT);
  };
  material.customProgramCacheKey = () => "winterPondIce";

  const geometry = new CircleGeometry(1, 160);
  geometry.rotateX(-Math.PI / 2);
  const ice = new Mesh(geometry, material);
  ice.name = "winter-pond-ice";
  ice.receiveShadow = true;
  object.add(ice);

  let mirror: Reflector | null = null;
  let mirrorGeometry: PlaneGeometry | null = null;
  if (options.mirror) {
    mirrorGeometry = new PlaneGeometry(2, 2);
    const resolution = options.mirrorResolution ?? 512;
    mirror = new Reflector(mirrorGeometry, {
      clipBias: 0.003,
      textureWidth: resolution,
      textureHeight: resolution,
      multisample: 0,
    });
    mirror.name = "winter-pond-mirror";
    mirror.rotation.x = -Math.PI / 2;
    // The mirror only renders the reflection; the ice draws it.
    const mirrorMaterial = mirror.material as MeshStandardMaterial;
    mirrorMaterial.colorWrite = false;
    mirrorMaterial.depthWrite = false;
    mirror.renderOrder = -10;
    iceUniforms.uMirror.value = mirror.getRenderTarget().texture;
    const render = mirror.onBeforeRender;
    const inverse = new Matrix4();
    const textureMatrix = (
      mirror.material as unknown as {
        uniforms: { textureMatrix: { value: Matrix4 } };
      }
    ).uniforms.textureMatrix.value;
    mirror.onBeforeRender = function (...args) {
      ice.visible = false;
      render.apply(this, args);
      ice.visible = true;
      inverse.copy(this.matrixWorld).invert();
      mirrorMatrix.multiplyMatrices(textureMatrix, inverse);
    };
    object.add(mirror);
  }

  function place(): void {
    const radius = rim + WINTER_ICE_UNDERLAP;
    ice.scale.set(radius, 1, radius);
    ice.position.y = groundY + WINTER_ICE_TOP;
    if (mirror) {
      mirror.scale.set(radius, radius, 1);
      mirror.position.y = groundY + WINTER_ICE_TOP;
    }
    options.uniforms.uIceRim.value = rim;
  }
  place();

  return {
    object,
    mirror,
    setGroundY(next) {
      groundY = next;
      place();
    },
    setRim(next) {
      rim = next;
      place();
    },
    setVisible(visible) {
      object.visible = visible;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      if (mirror) {
        mirror.dispose();
        mirrorGeometry?.dispose();
      }
      object.clear();
    },
  };
}

/** World position of the ice top centre, for tests and callers. */
export function winterIceTop(pond: WinterPond, target = new Vector3()): Vector3 {
  const ice = pond.object.getObjectByName("winter-pond-ice") as Object3D;
  return ice.getWorldPosition(target);
}
