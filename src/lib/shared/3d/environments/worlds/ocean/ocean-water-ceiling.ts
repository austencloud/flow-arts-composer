import {
  BackSide,
  CircleGeometry,
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector3,
  type Camera,
} from "three";
import { OCEAN_DEEP_WATER, OCEAN_DROP_DIRECTION, OCEAN_NOISE_GLSL } from "./ocean-plaza-materials";
import { OCEAN_SURFACE_HEIGHT } from "./ocean-plaza-layout";

/**
 * What the water looks like from twelve metres down. The surface is the sky:
 * a bright shifting ceiling with Snell's window, a round hole of daylight
 * straight overhead with the sun in it, and darker mirror-like water towards
 * the horizon, where the surface reflects the sea below it. Under the
 * ceiling, a dome gives the open water its colour: light blue-green above,
 * the fog's blue at eye level, and deep blue below, which is all that shows
 * where the shelf drops away.
 */

/** The water's colour at eye level: also the fog colour. */
export const OCEAN_WATER_COLOR = "#24739a";
/** Up towards the surface. */
const UPPER_WATER_COLOR = "#5fb6d0";
/** Down into the deep. */
const DEEP_WATER_COLOR = "#03203a";
/** Visibility about thirty metres. */
export const OCEAN_FOG_DENSITY = 0.046;

const CEILING_VERTEX = /* glsl */ `
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const CEILING_FRAGMENT = /* glsl */ `
  uniform float uTime;
  uniform vec3 uCameraPosition;
  uniform vec3 uSunDirection;
  uniform vec3 uSkyColor;
  uniform vec3 uSunColor;
  uniform vec3 uMirrorColor;
  uniform vec3 uFogColor;
  uniform vec3 uUpperColor;
  uniform vec3 uDeepColor;
  uniform float uFogDensity;
  varying vec3 vWorld;
  ${OCEAN_NOISE_GLSL}

  vec2 waveSlope(vec2 p, float t) {
    vec2 s = vec2(0.0);
    s += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.9 + t * 0.9) * 0.6;
    s += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 1.7 - t * 1.3) * 0.3;
    s += vec2(0.2, -0.98) * cos(dot(p, vec2(0.2, -0.98)) * 3.1 + t * 1.9) * 0.15;
    s += (vec2(opFbm(p * 0.35 + t * 0.05), opFbm(p.yx * 0.35 - t * 0.04)) - 0.5) * 0.9;
    return s;
  }

  void main() {
    vec3 view = normalize(vWorld - uCameraPosition);
    vec2 slope = waveSlope(vWorld.xz, uTime);
    // The ripple bends the direction we look through the surface.
    vec3 bent = normalize(view + vec3(slope.x, 0.0, slope.y) * 0.07);
    float up = clamp(bent.y, 0.0, 1.0);
    // Snell's window: rays within 48.6 degrees of straight up leave the water.
    float window = smoothstep(0.62, 0.7, up);
    // The bright disc of daylight, brightest in the middle.
    vec3 sky = uSkyColor * (0.75 + 0.5 * pow(up, 3.0));
    float sunAlign = max(dot(bent, uSunDirection), 0.0);
    sky += uSunColor * (pow(sunAlign, 900.0) * 6.0 + pow(sunAlign, 40.0) * 0.8);
    // Outside it the surface is a mirror of the water below: darker, with
    // moving bands where the swell tilts it.
    float tilt = length(slope);
    float shimmer = opFbm(vWorld.xz * 0.25 - uTime * 0.08);
    vec3 mirror = uMirrorColor * (0.85 + 0.35 * tilt + 0.2 * shimmer);
    // The rim of the window flashes where the swell catches it.
    float rim = smoothstep(0.08, 0.0, abs(up - 0.66)) * 0.35;
    vec3 colour = mix(mirror, sky, window) + uSkyColor * rim;
    float distance = length(vWorld - uCameraPosition);
    float fog = 1.0 - exp(-pow(uFogDensity * distance, 2.0));
    // Far across the ceiling the water swallows it into the same blue the
    // dome shows at that height, so no false horizon forms.
    vec3 water = view.y < 0.0
      ? mix(uFogColor, uDeepColor, smoothstep(0.0, -0.45, view.y))
      : mix(uFogColor, uUpperColor, smoothstep(0.02, 0.6, view.y));
    colour = mix(colour, water, clamp(fog, 0.0, 1.0));
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const DOME_FRAGMENT = /* glsl */ `
  uniform vec3 uUpper;
  uniform vec3 uMiddle;
  uniform vec3 uDeep;
  uniform vec2 uDropDir;
  uniform vec3 uDropColor;
  varying vec3 vDirection;
  void main() {
    vec3 dir = normalize(vDirection);
    float h = dir.y;
    vec3 colour = h < 0.0
      ? mix(uMiddle, uDeep, smoothstep(0.0, -0.45, h))
      : mix(uMiddle, uUpper, smoothstep(0.02, 0.6, h));
    // Towards the drop-off the open water is darker, down to the horizon.
    float drop = smoothstep(0.5, 0.95, dot(normalize(dir.xz + 1e-4), uDropDir))
      * smoothstep(0.3, -0.02, h);
    colour = mix(colour, uDropColor, drop * 0.7);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface OceanWaterCeiling {
  surface: Mesh<CircleGeometry, ShaderMaterial>;
  dome: Mesh<SphereGeometry, ShaderMaterial>;
  readonly fogColor: Color;
  update(deltaSeconds: number, motionScale: number, camera: Camera): void;
  dispose(): void;
}

export function createOceanWaterCeiling(options: {
  sunDirection: Readonly<Vector3>;
}): OceanWaterCeiling {
  const fogColor = new Color(OCEAN_WATER_COLOR);
  const surfaceMaterial = new ShaderMaterial({
    vertexShader: CEILING_VERTEX,
    fragmentShader: CEILING_FRAGMENT,
    side: DoubleSide,
    depthWrite: false,
    uniforms: {
      uTime: { value: 0 },
      uCameraPosition: { value: new Vector3() },
      uSunDirection: { value: options.sunDirection.clone() },
      uSkyColor: { value: new Color("#cdeef4") },
      uSunColor: { value: new Color("#fffbe8") },
      uMirrorColor: { value: new Color("#3d8fb0") },
      uFogColor: { value: fogColor.clone() },
      uUpperColor: { value: new Color(UPPER_WATER_COLOR) },
      uDeepColor: { value: new Color(DEEP_WATER_COLOR) },
      // Light comes down from above: looking up, the water is clearer.
      uFogDensity: { value: OCEAN_FOG_DENSITY * 0.62 },
    },
  });
  // A wide disc: its rim lies far past where the water hides it, so no
  // corner ever shows, even seen from above the surface.
  const surface = new Mesh(new CircleGeometry(600, 64), surfaceMaterial);
  surface.name = "OceanSurfaceCeiling";
  surface.rotation.x = Math.PI / 2;
  surface.position.y = OCEAN_SURFACE_HEIGHT;
  surface.frustumCulled = false;
  // Drawn after the opaque set so the boat hull sits in front of it.
  surface.renderOrder = -1;

  const domeMaterial = new ShaderMaterial({
    vertexShader: /* glsl */ `
      varying vec3 vDirection;
      void main() {
        vDirection = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: DOME_FRAGMENT,
    side: BackSide,
    depthTest: false,
    depthWrite: false,
    uniforms: {
      uUpper: { value: new Color(UPPER_WATER_COLOR) },
      uMiddle: { value: fogColor.clone() },
      uDeep: { value: new Color(DEEP_WATER_COLOR) },
      uDropDir: { value: OCEAN_DROP_DIRECTION.clone() },
      uDropColor: { value: new Color(OCEAN_DEEP_WATER) },
    },
  });
  const dome = new Mesh(new SphereGeometry(200, 32, 24), domeMaterial);
  dome.name = "OceanWaterDome";
  dome.renderOrder = -2;
  dome.frustumCulled = false;

  return {
    surface,
    dome,
    fogColor,
    update(deltaSeconds, motionScale, camera) {
      surfaceMaterial.uniforms.uTime!.value += deltaSeconds * Math.max(0, motionScale);
      camera.getWorldPosition(surfaceMaterial.uniforms.uCameraPosition!.value as Vector3);
      camera.getWorldPosition(dome.position);
      dome.parent?.worldToLocal(dome.position);
    },
    dispose() {
      surface.geometry.dispose();
      surfaceMaterial.dispose();
      dome.geometry.dispose();
      domeMaterial.dispose();
    },
  };
}
