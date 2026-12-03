import {
  BackSide,
  BufferAttribute,
  BufferGeometry,
  Mesh,
  PMREMGenerator,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  type Camera,
  type Texture,
  type WebGLRenderer,
} from "three";
import {
  CELESTIAL_HAZE_GLSL,
  CELESTIAL_SKY_GLSL,
  type CelestialSharedUniforms,
} from "./celestial-terrace-shading";
import { CLOUD_DECK_Y } from "./celestial-terrace-layout";

/**
 * The dawn sky and the sea of cloud below the terrace. Both read the shared
 * sun uniform, so the gold at the cloud horizon, the sun's disc, the lit
 * cloud tops and the pink cirrus all sit on the same side of the sky.
 */

export interface CelestialSkyPart {
  object: Mesh;
  update(deltaSeconds: number, camera: Camera): void;
  pulse(): void;
  dispose(): void;
}

const SKY_FRAGMENT = /* glsl */ `
${CELESTIAL_SKY_GLSL}
uniform float uTime;
uniform float uGlow;
uniform float uEnvironment;
varying vec3 vDir;
void main() {
  vec3 dir = normalize(vDir);
  vec3 sun = normalize(uSunDir);
  vec3 c = celestialSky(dir);
  float h = dir.y;
  if (uEnvironment > 0.5) {
    // Reflections see the lit cloud deck below the horizon.
    float below = smoothstep(0.0, -0.2, h);
    float side = dot(normalize(dir.xz + 1e-4), normalize(sun.xz)) * 0.5 + 0.5;
    c = mix(c, mix(vec3(0.4, 0.42, 0.58), vec3(0.85, 0.62, 0.48), side), below);
  } else {
    // High cirrus: long streaks, lit pink, warmer toward the sun.
    vec2 plane = dir.xz / (h + 0.12);
    float band = smoothstep(0.03, 0.12, h) * (1.0 - smoothstep(0.3, 0.6, h));
    vec2 q = vec2(plane.x * 0.7 + plane.y * 0.5, plane.y * 0.7 - plane.x * 0.5);
    float streak = ctFbm(vec3(q.x * 0.9 + uTime * 0.004, q.y * 5.5, 1.7));
    float wisp = smoothstep(0.52, 0.78, streak) * band;
    float facing = max(dot(dir, sun), 0.0);
    vec3 cirrus = mix(vec3(1.1, 0.68, 0.74), vec3(1.6, 1.0, 0.62), pow(facing, 3.0));
    c = mix(c, cirrus, wisp * 0.55);
    // The last stars, high up, where the sky is already deep blue.
    vec3 cell = floor(dir * 190.0);
    float star = ctHash(cell);
    if (star > 0.9965) {
      vec3 centre = (cell + 0.5) / 190.0;
      float d = length(dir - normalize(centre)) * 190.0;
      float twinkle = 0.75 + 0.25 * sin(uTime * (1.3 + star * 4.0) + star * 40.0);
      c += vec3(0.9, 0.95, 1.0) * (1.0 - smoothstep(0.0, 0.42, d)) * smoothstep(0.42, 0.85, h) * twinkle * 1.4;
    }
    // The sun itself: a small hot disc and a soft bloom round it.
    float cosAngle = dot(dir, sun);
    float disc = smoothstep(0.99986, 0.99991, cosAngle);
    c += vec3(5.0, 3.9, 2.6) * disc;
    c += vec3(1.0, 0.62, 0.3) * pow(max(cosAngle, 0.0), 900.0) * (1.2 + uGlow);
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const SKY_VERTEX = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

function skyMaterial(shared: CelestialSharedUniforms, environment: boolean): ShaderMaterial {
  return new ShaderMaterial({
    name: environment ? "celestial-sky-environment" : "celestial-sky",
    uniforms: {
      uSunDir: shared.uSunDir,
      uTime: { value: 0 },
      uGlow: { value: 0 },
      uEnvironment: { value: environment ? 1 : 0 },
    },
    vertexShader: SKY_VERTEX,
    fragmentShader: SKY_FRAGMENT,
    side: BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
  });
}

/** The sky dome, kept centred on the camera. */
export function createCelestialSky(
  shared: CelestialSharedUniforms,
  motionScale: number
): CelestialSkyPart {
  const material = skyMaterial(shared, false);
  const geometry = new SphereGeometry(450, 64, 32);
  const object = new Mesh(geometry, material);
  object.name = "celestial-sky";
  object.renderOrder = -10;
  object.frustumCulled = false;
  let glow = 0;
  return {
    object,
    update(deltaSeconds, camera) {
      object.position.copy(camera.position);
      material.uniforms.uTime!.value += deltaSeconds * motionScale;
      glow = Math.max(0, glow - deltaSeconds * 0.6);
      material.uniforms.uGlow!.value = glow;
    },
    pulse() {
      glow = 1;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * A prefiltered copy of the sky for reflections on marble, gold and brass.
 * Without it metal renders nearly black away from the sun's highlight.
 */
export function createCelestialEnvironmentMap(
  renderer: WebGLRenderer,
  shared: CelestialSharedUniforms
): Texture {
  const scene = new Scene();
  const material = skyMaterial(shared, true);
  const geometry = new SphereGeometry(50, 48, 24);
  scene.add(new Mesh(geometry, material));
  const generator = new PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.02);
  generator.dispose();
  geometry.dispose();
  material.dispose();
  return target.texture;
}

const CLOUD_VERTEX = /* glsl */ `
${CELESTIAL_SKY_GLSL}
uniform float uTime;
uniform float uWorldBase;
varying vec3 vWorld;
varying vec3 vNormal2;
varying float vHeight;
varying float vShadow;
float cloudHeight(vec2 xz) {
  vec2 drift = vec2(uTime * 0.55, uTime * 0.18);
  vec3 p = vec3((xz + drift) * 0.012, 0.0);
  float broad = ctFbm(p);
  float billow = ctFbm(vec3((xz + drift * 1.4) * 0.045, 3.7));
  float puff = ctNoise(vec3((xz + drift * 1.8) * 0.16, 8.1));
  float h = smoothstep(0.32, 0.78, broad) * 0.7 + billow * 0.45 + puff * 0.1;
  return h;
}
// Cumulus banks, in metres, that rise above the horizon line: modest from
// about 60 m out, towering at the far edge. Fuller on the sun's side, where
// they catch the light past the performer's shoulder.
float cloudTower(vec2 xz) {
  vec2 drift = vec2(uTime * 0.3, uTime * 0.1);
  float r = length(xz);
  float near = smoothstep(55.0, 140.0, r);
  float far = smoothstep(140.0, 330.0, r);
  float sunward = dot(xz / max(r, 1.0), normalize(uSunDir.xz)) * 0.5 + 0.5;
  float mass = ctFbm(vec3((xz + drift) * 0.0075, 5.3)) + sunward * 0.1;
  float lumps = ctFbm(vec3((xz + drift) * 0.03, 9.1));
  // Billows: rounded heads a few metres across, so a bank reads as cumulus
  // rather than a snow ridge.
  float billow = ctNoise(vec3((xz + drift * 1.3) * 0.085, 2.3));
  float heads = 0.72 + billow * billow * 0.6;
  return near * smoothstep(0.4, 0.7, mass) * (0.65 + lumps * 0.5) * heads * (22.0 + far * 12.0);
}
// The deck's height in metres above CLOUD_DECK_Y. Lower and calmer round the
// terrace's own tower so near tops never climb the drum; full swell further
// out, and the far banks rise above the horizon over the balustrade.
float cloudSurface(vec2 xz) {
  float r = length(xz);
  float open = smoothstep(12.0, 45.0, r);
  float amplitude = mix(5.0, 13.0, open);
  return (cloudHeight(xz) - 0.55) * amplitude - (1.0 - open) * 5.0 + cloudTower(xz);
}
void main() {
  vec3 p = position;
  float r = length(p.xz);
  float e = 1.2 + r * 0.012;
  float y = cloudSurface(p.xz);
  float yx = cloudSurface(p.xz + vec2(e, 0.0));
  float yz = cloudSurface(p.xz + vec2(0.0, e));
  p.y += y;
  vNormal2 = normalize(vec3(-(yx - y) / e, 1.0, -(yz - y) / e));
  vHeight = cloudHeight(p.xz) + cloudTower(p.xz) * 0.03;
  // Self-shadow: a crest between this point and the low sun hides it.
  vec2 toSun = normalize(uSunDir.xz);
  float lift = uSunDir.y / max(length(uSunDir.xz), 1e-3);
  float shade = 0.0;
  for (int i = 1; i <= 4; i++) {
    float ahead = float(i) * (7.0 + r * 0.04);
    float crest = cloudSurface(p.xz + toSun * ahead) - y;
    shade = max(shade, smoothstep(0.0, 2.5 + r * 0.02, crest - ahead * lift));
  }
  vShadow = shade;
  vec4 world = modelMatrix * vec4(p, 1.0);
  vWorld = world.xyz;
  gl_Position = projectionMatrix * viewMatrix * world;
}
`;

const CLOUD_FRAGMENT = /* glsl */ `
${CELESTIAL_SKY_GLSL}
uniform float uWorldBase;
${CELESTIAL_HAZE_GLSL}
varying vec3 vWorld;
varying vec3 vNormal2;
varying float vHeight;
varying float vShadow;
void main() {
  vec3 sun = normalize(uSunDir);
  vec3 n = normalize(vNormal2);
  vec3 toPoint = vWorld - cameraPosition;
  float reach = length(toPoint);
  vec3 v = toPoint / reach;
  // Soft, wrapped sunlight: cloud scatters light round its curves.
  float lit = clamp((dot(n, sun) * 2.2 + 0.3) / 1.3, 0.0, 1.0) * (1.0 - vShadow * 0.85);
  float top = smoothstep(0.25, 0.95, vHeight);
  vec3 valley = vec3(0.13, 0.19, 0.44);
  vec3 shade = vec3(0.34, 0.36, 0.6);
  vec3 gold = vec3(1.2, 0.76, 0.42);
  vec3 c = mix(valley, shade, top);
  c = mix(c, gold, lit * mix(0.25, 1.0, top));
  // Looking toward the sun the banks are backlit: a shaded body with a
  // bright gold edge where the cloud thins at its crest.
  float forward = pow(max(dot(v, sun), 0.0), 4.0);
  float facingAway = clamp(dot(n, -vec3(v.x, 0.0, v.z)) * 0.5 + 0.5, 0.0, 1.0);
  float crestEdge = (1.0 - clamp(abs(dot(n, v)) * 2.5, 0.0, 1.0)) * top;
  c = mix(c, mix(shade, gold, 0.35) * 0.9, forward * facingAway * 0.45);
  // Thin cloud toward the sun glows through: a warm body, a bright crest.
  c += gold * forward * top * 0.22;
  c += vec3(1.3, 0.8, 0.42) * forward * crestEdge * 1.1;
  // Fine texture so near cloud is not plastic.
  c *= 0.93 + ctNoise(vWorld * 0.35) * 0.1;
  vec3 skyDir = normalize(vec3(v.x, clamp(v.y, -0.04, 0.12), v.z));
  float haze = max((1.0 - exp(-pow(reach / 560.0, 1.7))) * 0.95, smoothstep(410.0, 492.0, reach));
  c = mix(c, celestialSky(skyDir), haze);
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

/** A radial grid, dense near the terrace and coarse toward the horizon. */
function cloudGeometry(rings: number, segments: number, outer: number): BufferGeometry {
  const positions: number[] = [0, 0, 0];
  for (let ring = 1; ring <= rings; ring += 1) {
    const t = ring / rings;
    const radius = outer * Math.pow(t, 2.3) + t * 6;
    for (let s = 0; s < segments; s += 1) {
      const a = (s / segments) * Math.PI * 2;
      positions.push(Math.cos(a) * radius, 0, Math.sin(a) * radius);
    }
  }
  const indices: number[] = [];
  for (let s = 0; s < segments; s += 1) {
    indices.push(0, 1 + ((s + 1) % segments), 1 + s);
  }
  for (let ring = 1; ring < rings; ring += 1) {
    const a = 1 + (ring - 1) * segments;
    const b = 1 + ring * segments;
    for (let s = 0; s < segments; s += 1) {
      const n = (s + 1) % segments;
      indices.push(a + s, b + n, b + s, a + s, a + n, b + n);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(positions), 3));
  geometry.setIndex(indices);
  return geometry;
}

/** The cloud deck: a drifting field of lit cumulus tops reaching the horizon. */
export function createCelestialCloudSea(
  shared: CelestialSharedUniforms,
  options: { motionScale: number; detail: "low" | "standard" }
): CelestialSkyPart {
  const geometry =
    options.detail === "low" ? cloudGeometry(90, 128, 560) : cloudGeometry(150, 220, 560);
  const material = new ShaderMaterial({
    name: "celestial-cloud-sea",
    uniforms: {
      uSunDir: shared.uSunDir,
      uWorldBase: shared.uWorldBase,
      uTime: { value: 0 },
    },
    vertexShader: CLOUD_VERTEX,
    fragmentShader: CLOUD_FRAGMENT,
    fog: false,
  });
  const object = new Mesh(geometry, material);
  object.name = "celestial-cloud-sea";
  object.position.y = CLOUD_DECK_Y;
  object.frustumCulled = false;
  return {
    object,
    update(deltaSeconds) {
      material.uniforms.uTime!.value += deltaSeconds * options.motionScale;
    },
    pulse() {},
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
