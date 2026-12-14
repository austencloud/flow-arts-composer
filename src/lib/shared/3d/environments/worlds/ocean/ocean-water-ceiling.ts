import {
  BackSide,
  CircleGeometry,
  Color,
  DoubleSide,
  Mesh,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
  Vector4,
  type Camera,
} from "three";
import { OCEAN_NOISE_GLSL } from "./ocean-plaza-materials";
import { OCEAN_SURFACE_HEIGHT } from "./ocean-plaza-layout";
import { OCEAN_WATER_GLSL, oceanWaterUniforms } from "./ocean-water-colour";

/**
 * What the water looks like from twelve metres down. The surface is the sky:
 *
 * - Straight overhead, Snell's window: a round hole of daylight with the sun
 *   in it, its rim flashing where the swell catches it.
 * - Outside the window the surface is a mirror of the water below: darker,
 *   with moving bands where the swell tilts it.
 * - Further off, the water just under the surface is full of scattered sun,
 *   so the far ceiling glows: a bright, shifting band across the top of the
 *   default view that sinks softly into the mid blue at eye level.
 *
 * Under the ceiling, a dome gives the open water the shared colour model
 * (ocean-water-colour.ts): one gradient from pale turquoise up to a clear
 * mid blue level, deeper only looking well down and towards the drop-off.
 */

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
  uniform vec3 uSkyColor;
  uniform vec3 uSunColor;
  uniform vec3 uMirrorColor;
  uniform vec3 uGlowColor;
  uniform vec4 uBoat;      // x, z, half-length, half-beam (metres)
  uniform vec2 uBoatAxis;  // the hull's length, ground plane
  varying vec3 vWorld;
  ${OCEAN_NOISE_GLSL}
  ${OCEAN_WATER_GLSL}

  vec2 waveSlope(vec2 p, float t) {
    vec2 s = vec2(0.0);
    s += vec2(0.8, 0.6) * cos(dot(p, vec2(0.8, 0.6)) * 0.9 + t * 0.9) * 0.6;
    s += vec2(-0.5, 0.86) * cos(dot(p, vec2(-0.5, 0.86)) * 1.7 - t * 1.3) * 0.3;
    s += vec2(0.2, -0.98) * cos(dot(p, vec2(0.2, -0.98)) * 3.1 + t * 1.9) * 0.15;
    s += (vec2(opFbm(p * 0.35 + t * 0.05), opFbm(p.yx * 0.35 - t * 0.04)) - 0.5) * 0.9;
    return s;
  }

  void main() {
    vec3 ray = vWorld - cameraPosition;
    float distance = length(ray);
    vec3 view = ray / max(distance, 1e-4);
    vec2 slope = waveSlope(vWorld.xz, uTime);
    float tilt = length(slope);
    // The ripple bends the direction we look through the surface.
    vec3 bent = normalize(view + vec3(slope.x, 0.0, slope.y) * 0.07);
    float up = clamp(bent.y, 0.0, 1.0);
    // Snell's window: rays within 48.6 degrees of straight up leave the water.
    float window = smoothstep(0.62, 0.7, up);
    vec3 sky = uSkyColor * (0.8 + 0.5 * pow(up, 3.0));
    float sunAlign = max(dot(bent, uWaterSun), 0.0);
    sky += uSunColor * (pow(sunAlign, 900.0) * 6.0 + pow(sunAlign, 40.0) * 0.8);
    // Outside it: a darker mirror of the water below, banded by the swell;
    // towards the horizon it mirrors the sunlit water near the surface and
    // brightens into a shifting glow.
    float shimmer = opFbm(vWorld.xz * 0.25 - uTime * 0.08);
    vec3 mirror = uMirrorColor * (0.75 + 0.45 * tilt + 0.3 * shimmer);
    float grazing = smoothstep(0.55, 0.12, up);
    mirror = mix(mirror, uGlowColor * (0.8 + 0.35 * tilt + 0.35 * shimmer), grazing);
    // The rim of the window flashes where the swell catches it.
    float rim = smoothstep(0.08, 0.0, abs(up - 0.66)) * 0.35;
    vec3 colour = mix(mirror, sky, window) + uSkyColor * rim;
    // Round the boat the surface is broken and bright: the hull sits in a
    // glowing, shifting ring of light, never in a blank haze.
    {
      vec2 rel = vWorld.xz - uBoat.xy;
      vec2 hullFrame = vec2(dot(rel, uBoatAxis), dot(rel, vec2(-uBoatAxis.y, uBoatAxis.x)));
      float reach = length(hullFrame / max(uBoat.zw, vec2(0.1)));
      // Ragged and moving: broken chop round the hull, not a clean ring.
      float chop = opFbm(vWorld.xz * 0.9 + vec2(uTime * 0.12, -uTime * 0.09));
      reach += (chop - 0.5) * 0.9;
      float halo = smoothstep(2.1, 1.0, reach) * (0.35 + 0.65 * smoothstep(0.3, 0.72, chop));
      halo *= 0.7 + 0.3 * shimmer + 0.35 * tilt;
      colour += uSkyColor * halo * 1.25;
    }

    // The water between: light comes down from above, so looking up the
    // water is clearer than looking across.
    float wet = cameraPosition.y < uWaterSurface ? 1.0 : 0.0;
    float through = max(distance * wet - uWaterClear, 0.0) * 0.75;
    vec3 k = uWaterExtinction * through;
    vec3 t = exp(-k * k);
    // Far off, the sunlit water just under the surface glows, and its glow
    // drifts with the swell; at the horizon it sinks into the open blue.
    float drift = 0.82 + 0.3 * opFbm(vWorld.xz * 0.045 + vec2(uTime * 0.05, -uTime * 0.035))
      + 0.12 * shimmer;
    // A long, soft rise from the eye-level blue into the glow: no band.
    float band = smoothstep(-0.02, 0.45, view.y);
    vec3 haze = mix(oceanWaterColour(view), uGlowColor * drift, band * 0.9 * wet);
    colour = colour * t + haze * (1.0 - t);
    gl_FragColor = vec4(colour, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const DOME_FRAGMENT = /* glsl */ `
  varying vec3 vDirection;
  ${OCEAN_WATER_GLSL}
  void main() {
    vec3 dir = normalize(vDirection);
    gl_FragColor = vec4(oceanWaterColour(dir), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface OceanWaterCeiling {
  surface: Mesh<CircleGeometry, ShaderMaterial>;
  dome: Mesh<SphereGeometry, ShaderMaterial>;
  /** Where the hull sits in the surface (ground x, z) and its heading. */
  setBoat(x: number, z: number, yaw: number): void;
  update(deltaSeconds: number, motionScale: number, camera: Camera): void;
  dispose(): void;
}

export function createOceanWaterCeiling(options: {
  sunDirection: Readonly<Vector3>;
}): OceanWaterCeiling {
  oceanWaterUniforms.uWaterSun.value.copy(options.sunDirection);
  const surfaceMaterial = new ShaderMaterial({
    vertexShader: CEILING_VERTEX,
    fragmentShader: CEILING_FRAGMENT,
    side: DoubleSide,
    depthWrite: false,
    uniforms: {
      ...oceanWaterUniforms,
      uTime: { value: 0 },
      uSkyColor: { value: new Color("#d6f3f6") },
      uSunColor: { value: new Color("#fffbe8") },
      uMirrorColor: { value: new Color("#2f84a6") },
      uGlowColor: { value: new Color("#8fdde2") },
      // Far away until the world places the boat.
      uBoat: { value: new Vector4(1e4, 1e4, 3.75, 1.1) },
      uBoatAxis: { value: new Vector2(1, 0) },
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
    uniforms: { ...oceanWaterUniforms },
  });
  const dome = new Mesh(new SphereGeometry(200, 32, 24), domeMaterial);
  dome.name = "OceanWaterDome";
  dome.renderOrder = -2;
  dome.frustumCulled = false;

  return {
    surface,
    dome,
    setBoat(x, z, yaw) {
      const boat = surfaceMaterial.uniforms.uBoat!.value as Vector4;
      boat.x = x;
      boat.y = z;
      (surfaceMaterial.uniforms.uBoatAxis!.value as Vector2).set(Math.cos(yaw), -Math.sin(yaw));
    },
    update(deltaSeconds, motionScale, camera) {
      surfaceMaterial.uniforms.uTime!.value += deltaSeconds * Math.max(0, motionScale);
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
