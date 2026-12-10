import {
  Color,
  Mesh,
  PlaneGeometry,
  ShaderMaterial,

  Vector4,
  type Fog,
  type FogExp2,
} from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";

import { BLOSSOM_POND } from "./blossom-garden-layout";
import type { BlossomLanternUniforms } from "./blossom-materials";

/**
 * The still pond behind the terrace. On the high tier it is a real mirror
 * (three's Reflector with this shader); on the other tiers the same shader
 * paints the sky and the lantern smears without a second render.
 *
 * Positions are garden-local (see blossom-materials.ts): the pond is a child
 * of the garden group, so groundY and the stage's z offset carry it.
 */

export const BLOSSOM_POND_MAX_RINGS = 10;
const LOBE_SCALE = 1.04;

export interface BlossomPond {
  object: Mesh;
  reflective: boolean;
  /** Water level, garden-local. */
  level: number;
  /** True when (x, z) is open water. */
  contains(x: number, z: number): boolean;
  /** A petal touched the water: start a ring there. */
  addRing(x: number, z: number): void;
  update(deltaSeconds: number, motionScale: number): void;
  setFog(fog: Fog | FogExp2 | null): void;
  dispose(): void;
}

const VERTEX = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = textureMatrix * vec4(position, 1.0);
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const FRAGMENT = /* glsl */ `
  uniform vec3 color;
  uniform sampler2D tDiffuse;
  uniform float uReflective;
  uniform float uTime;
  uniform vec3 uOrigin;
  uniform vec4 uLobes[3];
  uniform vec4 uRings[${BLOSSOM_POND_MAX_RINGS}];
  uniform vec3 uMoonDirection;
  uniform vec3 uDeep;
  uniform vec3 uSkyLow;
  uniform vec3 uSkyHigh;
  uniform vec4 uLanterns[14];
  uniform vec3 uLanternColor;
  uniform vec3 uFogColor;
  uniform float uFogDensity;
  varying vec4 vUv;
  varying vec3 vWorld;

  float lobeDistance(vec2 p) {
    float d = 10.0;
    for (int i = 0; i < 3; i++) {
      vec4 l = uLobes[i];
      d = min(d, length((p - l.xy) / l.zw));
    }
    return d;
  }

  void main() {
    vec3 p = vWorld - uOrigin;
    float shore = lobeDistance(p.xz);
    if (shore > 1.0) discard;

    // Almost still: a faint breath on the surface plus the petal rings.
    vec2 slope = vec2(
      sin(p.x * 1.7 + uTime * 0.6) + sin(p.z * 2.3 - uTime * 0.45),
      sin(p.z * 1.9 + uTime * 0.5) + sin(p.x * 2.6 + uTime * 0.35)
    ) * 0.0025;
    for (int i = 0; i < ${BLOSSOM_POND_MAX_RINGS}; i++) {
      vec4 ring = uRings[i];
      float age = uTime - ring.z;
      if (ring.w <= 0.0 || age < 0.0 || age > ring.w) continue;
      vec2 offset = p.xz - ring.xy;
      float d = length(offset);
      float front = age * 0.32;
      float band = d - front;
      float fade = (1.0 - age / ring.w) * exp(-abs(band) * 7.0);
      slope += offset / max(d, 0.001) * sin(band * 36.0) * fade * 0.03;
    }
    vec3 normal = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 view = normalize(cameraPosition - vWorld);
    float cosTheta = max(dot(view, normal), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - cosTheta, 5.0);

    vec3 reflected;
    if (uReflective > 0.5) {
      vec4 uv = vUv;
      uv.xy += slope * 3.0 * uv.w;
      reflected = texture2DProj(tDiffuse, uv).rgb * color;
    } else {
      vec3 r = reflect(-view, normal);
      reflected = mix(uSkyLow, uSkyHigh, smoothstep(0.0, 0.5, r.y));
      // Lantern smears: long warm streaks below each lantern.
      for (int i = 0; i < 14; i++) {
        vec4 l = uLanterns[i];
        if (l.y < -50.0) continue;
        vec2 toL = l.xz - p.xz;
        float across = abs(dot(normalize(vec2(view.z, -view.x)), toL));
        float along = length(toL);
        reflected += uLanternColor * 0.5 * exp(-across * across * 6.0) / (1.0 + along * 0.4);
      }
    }
    // A soft moon glade, so the water carries the moon's light even where
    // the disc itself is not in the mirror.
    vec3 r = reflect(-view, normal);
    float glade = pow(max(dot(r, normalize(uMoonDirection)), 0.0), 40.0);
    reflected += vec3(0.55, 0.62, 0.8) * glade * 0.5;

    float rim = smoothstep(0.82, 1.0, shore);
    vec3 water = mix(uDeep, reflected, clamp(fresnel * 1.3 + 0.1, 0.0, 0.7));
    water = mix(water, uDeep * 1.3, rim * 0.6);
    float depth = length(vWorld - cameraPosition);
    float fogFactor = 1.0 - exp(-uFogDensity * uFogDensity * depth * depth);
    water = mix(water, uFogColor, clamp(fogFactor, 0.0, 1.0));
    gl_FragColor = vec4(water, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export interface BlossomPondOptions {
  reflective: boolean;
  lanterns: BlossomLanternUniforms;
  textureWidth?: number;
}

export function createBlossomPond(options: BlossomPondOptions): BlossomPond {
  const lobes = BLOSSOM_POND.lobes;
  const minX = Math.min(...lobes.map((l) => l.x - l.rx * LOBE_SCALE));
  const maxX = Math.max(...lobes.map((l) => l.x + l.rx * LOBE_SCALE));
  const minZ = Math.min(...lobes.map((l) => l.z - l.rz * LOBE_SCALE));
  const maxZ = Math.max(...lobes.map((l) => l.z + l.rz * LOBE_SCALE));
  const width = maxX - minX;
  const depth = maxZ - minZ;
  const geometry = new PlaneGeometry(width, depth);
  const lobeUniform = lobes.map(
    (l) => new Vector4(l.x, l.z, l.rx * LOBE_SCALE, l.rz * LOBE_SCALE)
  );
  const rings = Array.from(
    { length: BLOSSOM_POND_MAX_RINGS },
    () => new Vector4(0, 0, 0, 0)
  );
  const shader = {
    name: "BlossomPondShader",
    uniforms: {
      color: { value: new Color("#7d879e") },
      tDiffuse: { value: null },
      textureMatrix: { value: null },
      uReflective: { value: options.reflective ? 1 : 0 },
      uTime: { value: 0 },
      uOrigin: options.lanterns.uOrigin,
      uLobes: { value: lobeUniform },
      uRings: { value: rings },
      uMoonDirection: options.lanterns.uMoonDirection,
      uDeep: { value: new Color("#0b1621") },
      uSkyLow: { value: new Color("#1d3048") },
      uSkyHigh: { value: new Color("#0b1624") },
      uLanterns: options.lanterns.uLanterns,
      uLanternColor: options.lanterns.uLanternColor,
      uFogColor: { value: new Color("#142738") },
      uFogDensity: { value: 0 },
    },
    vertexShader: VERTEX,
    fragmentShader: FRAGMENT,
  };

  let object: Mesh;
  let material: ShaderMaterial;
  if (options.reflective) {
    const reflector = new Reflector(geometry, {
      clipBias: 0.003,
      textureWidth: options.textureWidth ?? 1024,
      textureHeight: options.textureWidth ?? 1024,
      color: 0x7d879e,
      shader,
    });
    object = reflector;
    material = reflector.material as ShaderMaterial;
  } else {
    material = new ShaderMaterial({
      uniforms: {
        ...shader.uniforms,
        textureMatrix: { value: null },
      },
      vertexShader: VERTEX.replace(
        "vUv = textureMatrix * vec4(position, 1.0);",
        "vUv = vec4(0.0);"
      ),
      fragmentShader: FRAGMENT,
    });
    object = new Mesh(geometry, material);
  }
  // Shared uniforms must stay shared after Reflector clones its shader.
  material.uniforms.uOrigin = options.lanterns.uOrigin;
  material.uniforms.uMoonDirection = options.lanterns.uMoonDirection;
  material.uniforms.uLanterns = options.lanterns.uLanterns;
  material.uniforms.uLanternColor = options.lanterns.uLanternColor;
  material.uniforms.uRings = { value: rings };
  object.name = "blossom-pond";
  object.rotation.x = -Math.PI / 2;
  object.position.set((minX + maxX) / 2, BLOSSOM_POND.water, (minZ + maxZ) / 2);

  let time = 0;
  let nextRing = 0;
  let idleRing = 1.5;
  function contains(x: number, z: number): boolean {
    return lobes.some(
      (l) => Math.hypot((x - l.x) / l.rx, (z - l.z) / l.rz) < 0.97
    );
  }
  function addRing(x: number, z: number): void {
    rings[nextRing]!.set(x, z, time, 5.5);
    nextRing = (nextRing + 1) % BLOSSOM_POND_MAX_RINGS;
  }

  return {
    object,
    reflective: options.reflective,
    level: BLOSSOM_POND.water,
    contains,
    addRing,
    update(deltaSeconds, motionScale) {
      if (motionScale <= 0) return;
      time += deltaSeconds * motionScale;
      material.uniforms.uTime!.value = time;
      // Now and then a petal lands that the falling field did not carry.
      idleRing -= deltaSeconds * motionScale;
      if (idleRing <= 0) {
        idleRing = 2.5 + ((time * 7.31) % 1) * 3;
        const lobe = lobes[Math.floor((time * 3.7) % lobes.length)]!;
        const a = (time * 13.1) % (Math.PI * 2);
        const u = 0.25 + 0.55 * ((time * 5.3) % 1);
        addRing(lobe.x + Math.cos(a) * lobe.rx * u, lobe.z + Math.sin(a) * lobe.rz * u);
      }
    },
    setFog(fog) {
      if (!fog) {
        material.uniforms.uFogDensity!.value = 0;
        return;
      }
      (material.uniforms.uFogColor!.value as Color).copy(fog.color);
      material.uniforms.uFogDensity!.value =
        "density" in fog ? fog.density : 0;
    },
    dispose() {
      if (object instanceof Reflector) object.getRenderTarget().dispose();
      material.dispose();
      geometry.dispose();
    },
  };
}

