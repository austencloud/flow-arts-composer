import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  MeshStandardMaterial,
  NormalBlending,
  PlaneGeometry,
  Points,
  PointsMaterial,
  RGBAFormat,
  ShaderMaterial,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector3,
  type Camera,
  type Material,
  type Object3D,
} from "three";
import { flameLevel } from "./celestial-terrace-layout";

/**
 * What moves on the terrace: brazier flames, the palace lamps' glow, the
 * pennants, dust motes in the low light, two far birds and the armillary.
 * Every clock here runs on motion-scaled time, so reduced motion holds them
 * still.
 */

function glowTexture(): DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dx = (x + 0.5) / size - 0.5;
      const dy = (y + 0.5) / size - 0.5;
      const d = Math.min(1, Math.hypot(dx, dy) * 2);
      const a = Math.pow(1 - d, 2.2);
      const i = (y * size + x) * 4;
      data[i] = 255;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = Math.round(a * 255);
    }
  }
  const texture = new DataTexture(data, size, size, RGBAFormat);
  texture.colorSpace = SRGBColorSpace;
  texture.minFilter = LinearFilter;
  texture.magFilter = LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

const FLAME_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  // Billboard round the vertical axis: always faces the camera, stays upright.
  vec3 centre = (modelMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
  vec3 toCamera = cameraPosition - centre;
  vec3 right = normalize(vec3(toCamera.z, 0.0, -toCamera.x));
  vec3 world = centre + right * position.x * 1.0 + vec3(0.0, position.y, 0.0);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const FLAME_FRAGMENT = /* glsl */ `
uniform float uTime;
uniform float uSeed;
uniform float uLevel;
// 0: the outer flame, orange and licking; 1: the bright inner core.
uniform float uLayer;
varying vec2 vUv;
float h1(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n1(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(h1(i), h1(i + vec2(1, 0)), f.x), mix(h1(i + vec2(0, 1)), h1(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 uv = vUv;
  float speed = mix(2.2, 3.4, uLayer);
  float t = uTime * speed + uSeed * 10.0;
  // Noise that rises through the flame: it bends the body and tears the tips.
  float rise = n1(vec2(uv.x * 4.0, uv.y * 2.6 - t)) * 0.6 + n1(vec2(uv.x * 9.0, uv.y * 5.5 - t * 1.6)) * 0.4;
  float sway = (n1(vec2(uSeed * 7.0, t * 0.35)) - 0.5) * 0.5 * uv.y * uv.y;
  float x = (uv.x - 0.5) * 2.0 + sway + (rise - 0.5) * 0.45 * uv.y;
  // A teardrop: round at the bowl, drawn to a point at the top.
  float y = uv.y;
  float width = sqrt(max(y, 0.0)) * pow(max(1.0 - y, 0.0), 1.25) * 1.9;
  float edge = abs(x) / max(width, 1e-3);
  float soft = mix(0.55, 0.35, uLayer);
  float body = 1.0 - smoothstep(1.0 - soft, 1.0, edge);
  // Tongues: the top of the flame breaks up where the rising noise is thin.
  float tear = smoothstep(0.35, 0.95, y) * (1.0 - smoothstep(0.25, 0.75, rise + 0.2 * (1.0 - y)));
  body *= 1.0 - tear;
  body *= smoothstep(0.0, 0.1, y);
  vec3 outer = mix(vec3(1.0, 0.42, 0.1), vec3(0.95, 0.3, 0.08), smoothstep(0.25, 0.9, y));
  vec3 inner = mix(vec3(1.0, 0.86, 0.55), vec3(1.0, 0.56, 0.18), smoothstep(0.1, 0.8, y));
  vec3 c = mix(outer, inner, uLayer);
  float strength = mix(0.75, 0.85, uLayer) * (1.0 - 0.45 * y);
  if (uLayer < 0.5) {
    // The outer flame is painted over what is behind it, so it still reads
    // as orange against the bright sky on the sun's side.
    gl_FragColor = vec4(c * strength * 1.4 * uLevel, body * 0.8 * min(uLevel, 1.0));
  } else {
    gl_FragColor = vec4(c * body * strength * uLevel, body * uLevel);
  }
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export interface CelestialFlame {
  object: Group;
  /** The outer flame's and the core's materials; both read one clock. */
  materials: ShaderMaterial[];
}

/** One layer of a flame: an upright billboard with its own shape and pace. */
function flameLayer(seed: number, layer: 0 | 1): Mesh {
  const width = layer === 0 ? 0.34 : 0.19;
  const height = layer === 0 ? 0.62 : 0.4;
  const geometry = new PlaneGeometry(width, height);
  geometry.translate(0, height / 2 - 0.02, 0);
  const material = new ShaderMaterial({
    name: layer === 0 ? "celestial-flame" : "celestial-flame-core",
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: seed + layer * 3.17 },
      uLevel: { value: 1 },
      uLayer: { value: layer },
    },
    vertexShader: FLAME_VERTEX,
    fragmentShader: FLAME_FRAGMENT,
    transparent: true,
    depthWrite: false,
    blending: layer === 0 ? NormalBlending : AdditiveBlending,
    side: DoubleSide,
  });
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = 5 + layer;
  return mesh;
}

export function createFlame(seed: number, glow: DataTexture): CelestialFlame {
  const object = new Group();
  object.name = "celestial-brazier-flame";
  const outer = flameLayer(seed, 0);
  const core = flameLayer(seed, 1);
  const halo = new Sprite(
    new SpriteMaterial({
      map: glow,
      color: new Color(1.0, 0.55, 0.22),
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  halo.scale.set(1.3, 1.3, 1);
  halo.position.y = 0.24;
  halo.renderOrder = 4;
  object.add(outer, core, halo);
  return {
    object,
    materials: [outer.material as ShaderMaterial, core.material as ShaderMaterial],
  };
}

export interface CelestialFlames {
  object: Group;
  readonly count: number;
  setPlacements(points: readonly Vector3[]): void;
  update(seconds: number, motionScale: number, flare: number): number[];
  dispose(): void;
}

/** Flames for the brazier posts. Grows or shrinks with the post count. */
export function createCelestialFlames(): CelestialFlames {
  const object = new Group();
  object.name = "celestial-brazier-flames";
  const glow = glowTexture();
  const flames: CelestialFlame[] = [];
  return {
    object,
    get count() {
      return flames.length;
    },
    setPlacements(points) {
      while (flames.length < points.length) {
        const flame = createFlame(flames.length * 0.37 + 0.11, glow);
        flames.push(flame);
        object.add(flame.object);
      }
      flames.forEach((flame, index) => {
        const point = points[index];
        flame.object.visible = Boolean(point);
        if (point) flame.object.position.copy(point);
      });
    },
    update(seconds, motionScale, flare) {
      return flames.map((flame, index) => {
        const level = flameLevel(index, seconds, motionScale) * (1 + flare * 0.6);
        for (const material of flame.materials) {
          material.uniforms.uTime!.value = seconds;
          material.uniforms.uLevel!.value = level;
        }
        flame.object.scale.setScalar(1 + flare * 0.35);
        return level;
      });
    },
    dispose() {
      for (const flame of flames) {
        for (const child of flame.object.children) {
          if (child instanceof Mesh) child.geometry.dispose();
          if (child instanceof Mesh || child instanceof Sprite) (child.material as Material).dispose();
        }
      }
      glow.dispose();
      object.clear();
    },
  };
}

/** A warm halo at each palace lamp, hidden behind the piers it hangs between. */
export function createLampGlows(mounts: readonly Object3D[]): { object: Group; dispose(): void } {
  const object = new Group();
  object.name = "celestial-lamp-glows";
  const glow = glowTexture();
  const material = new SpriteMaterial({
    map: glow,
    color: new Color(1.0, 0.62, 0.28),
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  for (const mount of mounts) {
    const sprite = new Sprite(material);
    sprite.position.copy(mount.position);
    sprite.scale.setScalar(2.6);
    object.add(sprite);
  }
  return {
    object,
    dispose() {
      material.dispose();
      glow.dispose();
      object.clear();
    },
  };
}

export interface CelestialPennants {
  object: Group;
  update(seconds: number): void;
  dispose(): void;
}

/** Long pennants streaming from the palace's finials, stirring in the wind. */
export function createPennants(mounts: readonly Object3D[]): CelestialPennants {
  const object = new Group();
  object.name = "celestial-pennants";
  const length = 6.5;
  const geometry = new PlaneGeometry(length, 0.9, 32, 2);
  geometry.translate(length / 2, -0.45, 0);
  const time = { value: 0 };
  const material = new MeshStandardMaterial({
    name: "celestial-pennant",
    color: new Color(0.1, 0.17, 0.42),
    roughness: 0.8,
    side: DoubleSide,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uTime = time;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uTime;\nvarying float vAlong;")
      .replace(
        "#include <begin_vertex>",
        `vec3 transformed = vec3(position);
        float along = clamp(position.x / ${length.toFixed(1)}, 0.0, 1.0);
        vAlong = along;
        // Taper to a point, ripple, and sag a little toward the tail.
        float across = clamp((position.y + 0.9) / 0.9, 0.0, 1.0);
        transformed.y = -(1.0 - across) * 0.9 * (1.0 - along * 0.85) - along * along * 0.9;
        transformed.z += sin(along * 5.5 - uTime * 2.3) * along * 0.55 + sin(along * 11.0 - uTime * 3.7) * along * 0.12;
        transformed.y += sin(along * 4.0 - uTime * 1.9) * along * 0.18;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vAlong;")
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.95, 0.68, 0.24), step(vAlong, 0.07) + step(0.12, vAlong) * step(vAlong, 0.14));`
      );
  };
  material.customProgramCacheKey = () => "celestial-pennant";
  // The wind blows toward +X and a little toward the camera.
  const windYaw = -0.35;
  for (const mount of mounts) {
    const pennant = new Mesh(geometry, material);
    pennant.position.copy(mount.position);
    pennant.rotation.y = windYaw;
    pennant.castShadow = false;
    object.add(pennant);
  }
  return {
    object,
    update(seconds) {
      time.value = seconds;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      object.clear();
    },
  };
}

export interface CelestialMotes {
  object: Points;
  setRadius(radius: number): void;
  update(deltaSeconds: number, motionScale: number): void;
  dispose(): void;
}

/** Dust drifting in the low light just above the floor. */
export function createMotes(radius: number, count: number, random: () => number): CelestialMotes {
  const positions = new Float32Array(count * 3);
  const phase = new Float32Array(count);
  let reach = radius;
  function seed(index: number): void {
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(random()) * reach * 0.9;
    positions[index * 3] = Math.sin(a) * r;
    positions[index * 3 + 1] = 0.35 + random() * 2.4;
    positions[index * 3 + 2] = Math.cos(a) * r;
    phase[index] = random() * Math.PI * 2;
  }
  for (let index = 0; index < count; index += 1) seed(index);
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(positions, 3));
  const texture = glowTexture();
  const material = new PointsMaterial({
    map: texture,
    color: new Color(1.0, 0.86, 0.62),
    size: 0.05,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
    blending: AdditiveBlending,
  });
  const object = new Points(geometry, material);
  object.name = "celestial-motes";
  object.frustumCulled = false;
  let clock = 0;
  return {
    object,
    setRadius(next) {
      reach = next;
      for (let index = 0; index < count; index += 1) seed(index);
      geometry.attributes.position!.needsUpdate = true;
    },
    update(deltaSeconds, motionScale) {
      if (motionScale <= 0) return;
      const dt = deltaSeconds * motionScale;
      clock += dt;
      for (let index = 0; index < count; index += 1) {
        const p = phase[index]!;
        const x = positions[index * 3]! + Math.sin(clock * 0.21 + p) * dt * 0.05 + dt * 0.03;
        const z = positions[index * 3 + 2]! + Math.cos(clock * 0.17 + p) * dt * 0.05;
        positions[index * 3] = x;
        positions[index * 3 + 1] = positions[index * 3 + 1]! + Math.sin(clock * 0.37 + p * 1.7) * dt * 0.03;
        positions[index * 3 + 2] = z;
        if (Math.hypot(x, z) > reach * 0.95) {
          positions[index * 3] = -x * 0.9;
          positions[index * 3 + 2] = -z * 0.9;
        }
      }
      geometry.attributes.position!.needsUpdate = true;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
      texture.dispose();
    },
  };
}

export interface CelestialBirds {
  object: Group;
  update(seconds: number): void;
  dispose(): void;
}

/** A pair of birds far off over the cloud, small and slow. */
export function createBirds(): CelestialBirds {
  const object = new Group();
  object.name = "celestial-birds";
  const wing = new BufferGeometry();
  wing.setAttribute(
    "position",
    new BufferAttribute(new Float32Array([0, 0, -0.25, 0, 0, 0.3, 1.1, 0.05, 0.05]), 3)
  );
  wing.computeVertexNormals();
  const material = new MeshStandardMaterial({
    color: new Color(0.16, 0.15, 0.2),
    roughness: 0.9,
    side: DoubleSide,
  });
  const birds = [0, 1].map((index) => {
    const bird = new Group();
    const left = new Mesh(wing, material);
    const right = new Mesh(wing, material);
    right.scale.x = -1;
    bird.add(left, right);
    bird.scale.setScalar(0.9);
    object.add(bird);
    return { bird, left, right, offset: index * 0.9 };
  });
  return {
    object,
    update(seconds) {
      for (const { bird, left, right, offset } of birds) {
        const t = seconds * 0.045 + offset * 0.06;
        const x = -40 + Math.cos(t) * 46 + offset * 2.4;
        const z = -95 + Math.sin(t) * 22 + offset * 1.6;
        const y = 16 + Math.sin(t * 3 + offset) * 2 + offset * 0.8;
        bird.position.set(x, y, z);
        bird.rotation.y = Math.atan2(-Math.sin(t) * 46, Math.cos(t) * 22) + Math.PI / 2;
        // Flap for a while, then glide.
        const cycle = (seconds * 0.25 + offset) % 1;
        const flap = cycle < 0.55 ? Math.sin(seconds * 6.5 + offset * 3) * 0.6 : 0.12;
        left.rotation.z = flap;
        right.rotation.z = -flap;
      }
    },
    dispose() {
      wing.dispose();
      material.dispose();
      object.clear();
    },
  };
}

export interface CelestialArmillary {
  update(deltaSeconds: number, motionScale: number, camera: Camera): void;
  dispose(): void;
  readonly glint: Sprite;
}

/**
 * Turns the armillary's rotor slowly and flashes a glint on a ring when that
 * ring comes round to mirror the sun toward the camera.
 */
export function createArmillaryMotion(
  rotor: Object3D | undefined,
  rings: Object3D | undefined,
  sunDirection: Readonly<Vector3>
): CelestialArmillary {
  const glowMap = glowTexture();
  const glint = new Sprite(
    new SpriteMaterial({
      map: glowMap,
      color: new Color(1.0, 0.85, 0.55),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      blending: AdditiveBlending,
    })
  );
  glint.name = "celestial-armillary-glint";
  glint.scale.setScalar(0.9);
  // On the rotor, not the rings: the rings' node carries a quantisation scale.
  rotor?.add(glint);
  const normals = [
    new Vector3(0, Math.cos(0.408), Math.sin(0.408)),
    new Vector3(0, 0, 1),
    new Vector3(1, 0, 0),
  ];
  const world = new Vector3();
  const centre = new Vector3();
  const toCamera = new Vector3();
  const half = new Vector3();
  const inPlane = new Vector3();
  return {
    glint,
    update(deltaSeconds, motionScale, camera) {
      if (!rotor || !rings) return;
      rotor.rotation.y += deltaSeconds * motionScale * 0.11;
      rings.updateWorldMatrix(true, false);
      centre.setFromMatrixPosition(rings.matrixWorld);
      toCamera.copy(camera.position).sub(centre).normalize();
      half.copy(sunDirection).add(toCamera).normalize();
      let best = 0;
      let bestNormal: Vector3 | null = null;
      for (const normal of normals) {
        world.copy(normal).transformDirection(rings.matrixWorld);
        const strength = Math.pow(1 - Math.abs(world.dot(half)), 60);
        if (strength > best) {
          best = strength;
          bestNormal = world.clone();
        }
      }
      const material = glint.material as SpriteMaterial;
      material.opacity = Math.min(1, best * 1.6);
      if (bestNormal) {
        inPlane.copy(half).addScaledVector(bestNormal, -half.dot(bestNormal)).normalize();
        // Into the rings' local frame, on the ring at its radius.
        rotor.updateWorldMatrix(true, false);
        const local = inPlane.clone().transformDirection(rotor.matrixWorld.clone().invert());
        glint.position.copy(local.multiplyScalar(1.3));
      }
    },
    dispose() {
      (glint.material as SpriteMaterial).dispose();
      glowMap.dispose();
      glint.removeFromParent();
    },
  };
}
