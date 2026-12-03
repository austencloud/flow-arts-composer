import {
  AdditiveBlending,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Group,
  Mesh,
  NormalBlending,
  Points,
  ShaderMaterial,
  UniformsLib,
  UniformsUtils,
  Vector3,
  type Camera,
} from "three";

import {
  EMBER_RIVER_HALF_WIDTH,
  EMBER_SMOKE_SOURCES,
  EMBER_WIND_DIRECTION,
  emberRiverPointsWithin,
} from "./ember-shelf-layout";

export interface EmberLife {
  object: Group;
  update(seconds: number, camera: Camera): void;
  dispose(): void;
}

/**
 * What moves near the shelf, besides the lava itself: a few real sparks rising
 * off the river and drifting on the heat, thin smoke columns leaning with the
 * one wind, and the shimmer of hot air over the near reach. Every motion is a
 * function of one clock, so reduced motion simply stops the clock.
 */
export function createEmberLife(options: {
  sparkCount: number;
  shimmer: boolean;
  random: () => number;
}): EmberLife {
  const object = new Group();
  object.name = "EmberLife";
  const wind = new Vector3().copy(EMBER_WIND_DIRECTION);
  const disposers: (() => void)[] = [];
  const clocks: { value: number }[] = [];

  // ---- Sparks off the near river.
  const reach = emberRiverPointsWithin(70);
  if (options.sparkCount > 0 && reach.length > 1) {
    const positions = new Float32Array(options.sparkCount * 3);
    const seeds = new Float32Array(options.sparkCount * 4);
    for (let index = 0; index < options.sparkCount; index += 1) {
      const point = reach[Math.floor(options.random() * reach.length)]!;
      const across = (options.random() - 0.5) * EMBER_RIVER_HALF_WIDTH * 1.4;
      positions.set([point.x + across, point.y + 0.2, point.z + across * 0.5], index * 3);
      seeds.set(
        [options.random(), options.random(), options.random(), options.random()],
        index * 4
      );
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("aSeed", new Float32BufferAttribute(seeds, 4));
    const time = { value: 0 };
    clocks.push(time);
    const material = new ShaderMaterial({
      name: "EmberRiverSparks",
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      uniforms: { uTime: time, uWind: { value: wind } },
      vertexShader: /* glsl */ `
        attribute vec4 aSeed;
        uniform float uTime;
        uniform vec3 uWind;
        varying float vHeat;
        void main() {
          float life = 3.5 + aSeed.x * 4.0;
          float t = fract((uTime + aSeed.y * 40.0) / life);
          float seconds = t * life;
          vec3 p = position;
          p.y += seconds * (0.9 + aSeed.z * 1.1) - seconds * seconds * 0.035;
          p += uWind * seconds * (0.6 + aSeed.w * 0.8);
          p.x += sin(seconds * 2.1 + aSeed.w * 6.0) * 0.35;
          p.z += cos(seconds * 1.7 + aSeed.x * 6.0) * 0.35;
          vHeat = (1.0 - t) * smoothstep(0.0, 0.06, t);
          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          gl_PointSize = clamp((0.05 + aSeed.z * 0.05) * 600.0 / -mv.z, 1.0, 4.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying float vHeat;
        void main() {
          vec2 c = gl_PointCoord - 0.5;
          float a = smoothstep(0.5, 0.0, length(c)) * vHeat;
          gl_FragColor = vec4(mix(vec3(1.0, 0.35, 0.06), vec3(1.0, 0.8, 0.45), vHeat) * a * 2.2, a);
        }
      `,
    });
    const sparks = new Points(geometry, material);
    sparks.name = "EmberRiverSparks";
    sparks.frustumCulled = false;
    object.add(sparks);
    disposers.push(() => {
      geometry.dispose();
      material.dispose();
    });
  }

  // ---- Thin smoke columns: camera-facing ribbons that lean with the wind.
  const smokeTime = { value: 0 };
  clocks.push(smokeTime);
  const smokeMaterial = new ShaderMaterial({
    name: "EmberSmokeColumn",
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    side: DoubleSide,
    fog: true,
    uniforms: {
      ...UniformsUtils.clone(UniformsLib.fog),
      uTime: smokeTime,
      uLit: { value: new Color("#c4532a") },
      uAsh: { value: new Color("#141214") },
    },
    vertexShader: /* glsl */ `
      #include <fog_pars_vertex>
      varying vec2 vUv;
      void main() {
        vUv = uv;
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }
    `,
    fragmentShader: /* glsl */ `
      #include <fog_pars_fragment>
      uniform float uTime;
      uniform vec3 uLit;
      uniform vec3 uAsh;
      varying vec2 vUv;
      float h2(vec2 p) {
        vec3 p3 = fract(vec3(p.xyx) * 0.1031);
        p3 += dot(p3, p3.yzx + 33.33);
        return fract((p3.x + p3.y) * p3.z);
      }
      float n2(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(h2(i), h2(i + vec2(1.0, 0.0)), f.x),
                   mix(h2(i + vec2(0.0, 1.0)), h2(i + vec2(1.0, 1.0)), f.x), f.y);
      }
      void main() {
        float across = abs(vUv.x - 0.5) * 2.0;
        float wisps = n2(vec2(vUv.x * 5.0, vUv.y * 7.0 - uTime * 0.35)) * 0.6
          + n2(vec2(vUv.x * 13.0 + 3.0, vUv.y * 17.0 - uTime * 0.6)) * 0.4;
        float body = smoothstep(0.85, 0.05, across + (wisps - 0.5) * 0.9);
        float alpha = body * smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.35, vUv.y);
        alpha *= 0.12 * (0.35 + wisps);
        vec3 colour = mix(uAsh, uLit * 0.6, exp(-vUv.y * 9.0));
        gl_FragColor = vec4(colour, alpha);
        #include <fog_fragment>
      }
    `,
  });
  const ribbons: { mesh: Mesh; geometry: BufferGeometry; base: Vector3; height: number }[] = [];
  for (const [index, source] of EMBER_SMOKE_SOURCES.entries()) {
    const geometry = createRibbonGeometry(24);
    const mesh = new Mesh(geometry, smokeMaterial);
    mesh.name = `EmberSmokeColumn-${index}`;
    mesh.frustumCulled = false;
    object.add(mesh);
    ribbons.push({
      mesh,
      geometry,
      base: new Vector3(source.x, source.y, source.z),
      height: source.height,
    });
  }
  disposers.push(() => {
    for (const ribbon of ribbons) ribbon.geometry.dispose();
    smokeMaterial.dispose();
  });

  // ---- Heat shimmer over the near reach of the river.
  if (options.shimmer && reach.length > 1) {
    const shimmerTime = { value: 0 };
    clocks.push(shimmerTime);
    const positions: number[] = [];
    const uvs: number[] = [];
    let along = 0;
    for (let index = 0; index < reach.length; index += 1) {
      const point = reach[index]!;
      if (index > 0) {
        const previous = reach[index - 1]!;
        along += Math.hypot(point.x - previous.x, point.z - previous.z);
      }
      positions.push(point.x, point.y + 0.1, point.z, point.x, point.y + 3.4, point.z);
      uvs.push(along, 0, along, 1);
    }
    const indices: number[] = [];
    for (let index = 0; index < reach.length - 1; index += 1) {
      const a = index * 2;
      indices.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
    geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    const material = new ShaderMaterial({
      name: "EmberHeatShimmer",
      transparent: true,
      depthWrite: false,
      blending: AdditiveBlending,
      side: DoubleSide,
      uniforms: { uTime: shimmerTime },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        varying vec2 vUv;
        void main() {
          float rise = sin(vUv.x * 2.1 + sin(vUv.y * 9.0 - uTime * 3.1) * 1.4 - uTime * 0.7);
          float ripple = sin(vUv.y * 23.0 - uTime * 5.3 + vUv.x * 0.8) * 0.5 + 0.5;
          float a = (rise * 0.5 + 0.5) * ripple * smoothstep(0.0, 0.25, vUv.y) * smoothstep(1.0, 0.3, vUv.y);
          gl_FragColor = vec4(vec3(1.0, 0.42, 0.12) * a * 0.05, a * 0.05);
        }
      `,
    });
    const shimmer = new Mesh(geometry, material);
    shimmer.name = "EmberHeatShimmer";
    object.add(shimmer);
    disposers.push(() => {
      geometry.dispose();
      material.dispose();
    });
  }

  const toCamera = new Vector3();
  return {
    object,
    update(seconds, camera) {
      for (const clock of clocks) clock.value = seconds;
      for (const ribbon of ribbons) {
        // Turn each column about its own lean to face the camera.
        toCamera.subVectors(camera.position, ribbon.base).setY(0);
        const yaw = Math.atan2(toCamera.x, toCamera.z);
        layRibbon(ribbon.geometry, ribbon.base, ribbon.height, yaw, wind);
      }
    },
    dispose() {
      for (const dispose of disposers) dispose();
      object.clear();
    },
  };
}

function createRibbonGeometry(rows: number): BufferGeometry {
  const positions = new Float32Array((rows + 1) * 2 * 3);
  const uvs: number[] = [];
  const indices: number[] = [];
  for (let row = 0; row <= rows; row += 1) {
    uvs.push(0, row / rows, 1, row / rows);
    if (row < rows) {
      const a = row * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("uv", new Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices);
  return geometry;
}

/** A column that rises, widens and leans downwind, facing the camera's yaw. */
function layRibbon(
  geometry: BufferGeometry,
  base: Vector3,
  height: number,
  yaw: number,
  wind: Vector3
): void {
  const position = geometry.getAttribute("position") as Float32BufferAttribute;
  const rows = position.count / 2 - 1;
  const sideX = Math.cos(yaw);
  const sideZ = -Math.sin(yaw);
  for (let row = 0; row <= rows; row += 1) {
    const t = row / rows;
    const y = base.y + t * height;
    const lean = Math.pow(t, 1.6) * height * 0.55;
    const cx = base.x + wind.x * lean;
    const cz = base.z + wind.z * lean;
    const half = 0.6 + t * height * 0.16;
    position.setXYZ(row * 2, cx - sideX * half, y, cz - sideZ * half);
    position.setXYZ(row * 2 + 1, cx + sideX * half, y, cz + sideZ * half);
  }
  position.needsUpdate = true;
}
