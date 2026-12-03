import {
  CircleGeometry,
  Color,
  Group,
  LatheGeometry,
  Mesh,
  ShaderMaterial,
  Vector2,
  type Material,
} from "three";
import { Reflector } from "three/examples/jsm/objects/Reflector.js";
import { TERRACE_FLOOR_TOP } from "./celestial-terrace-layout";

/**
 * The terrace the performers stand on: a disc of polished marble flush at
 * TERRACE_FLOOR_TOP, a moulded stone lip round its rim, and the round tower
 * drum below it that drops away into the cloud. Built for one radius and
 * rebuilt for another; the floor's slabs and the drum's courses are shaded in
 * world space, so they keep their size as the terrace grows.
 */
export interface CelestialTerraceFloor {
  object: Group;
  readonly radius: number;
  /** The live rim uniform the floor material reads. */
  readonly rim: { value: number };
  setRadius(radius: number): void;
  update(deltaSeconds: number): void;
  dispose(): void;
}

const DRUM_BOTTOM = -70;

function lipProfile(rim: number): Vector2[] {
  // (radius, height) from the floor edge, out over the lip, down the drum.
  const points: [number, number][] = [
    [rim - 0.04, TERRACE_FLOOR_TOP - 0.001],
    [rim + 0.16, TERRACE_FLOOR_TOP - 0.001],
    [rim + 0.2, TERRACE_FLOOR_TOP - 0.04],
    [rim + 0.2, TERRACE_FLOOR_TOP - 0.16],
    [rim + 0.3, TERRACE_FLOOR_TOP - 0.22],
    [rim + 0.3, TERRACE_FLOOR_TOP - 0.42],
    [rim + 0.1, TERRACE_FLOOR_TOP - 0.62],
    [rim + 0.08, -1.1],
    [rim + 0.22, -1.25],
    [rim + 0.22, -1.6],
    [rim, -2.0],
    [rim - 0.12, -2.4],
    [rim - 0.12, -6.5],
    [rim - 0.02, -6.7],
    [rim - 0.02, -7.2],
    [rim - 0.16, -7.4],
    [rim - 0.16, DRUM_BOTTOM],
  ];
  return points.map(([r, y]) => new Vector2(r, y)).reverse();
}

const REFLECTION_SHADER = {
  name: "CelestialFloorReflection",
  uniforms: {
    color: { value: null as Color | null },
    tDiffuse: { value: null },
    textureMatrix: { value: null },
    uStrength: { value: 0.16 },
    uRim: { value: 5.2 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vUv = textureMatrix * vec4(position, 1.0);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vWorld = world.xyz;
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uStrength;
    uniform float uRim;
    varying vec4 vUv;
    varying vec3 vWorld;
    void main() {
      vec2 uv = vUv.xy / vUv.w;
      // A few taps: the polish is soft, not a mirror.
      vec2 o = vec2(0.0035, 0.0045);
      vec3 c = texture2D(tDiffuse, uv).rgb * 0.36;
      c += texture2D(tDiffuse, uv + vec2(o.x, o.y)).rgb * 0.16;
      c += texture2D(tDiffuse, uv + vec2(-o.x, o.y)).rgb * 0.16;
      c += texture2D(tDiffuse, uv + vec2(o.x, -o.y)).rgb * 0.16;
      c += texture2D(tDiffuse, uv + vec2(-o.x, -o.y)).rgb * 0.16;
      // The sun's own glow in the reflection would burn the polish white.
      c = c / (1.0 + max(dot(c, vec3(0.333)) - 0.5, 0.0));
      vec3 v = normalize(vWorld - cameraPosition);
      float grazing = pow(1.0 - abs(v.y), 3.0);
      float edge = 1.0 - smoothstep(uRim - 0.9, uRim - 0.3, length(vWorld.xz));
      float alpha = uStrength * (0.3 + 0.7 * grazing) * edge;
      gl_FragColor = vec4(c, alpha);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

export function createCelestialTerraceFloor(options: {
  radius: number;
  floorMaterial: Material;
  stoneMaterial: Material;
  reflections: boolean;
  reflectionResolution: number;
  shadows: boolean;
  rim: { value: number };
}): CelestialTerraceFloor {
  const object = new Group();
  object.name = "celestial-terrace";
  const rim = options.rim;
  let radius = options.radius;

  const floor = new Mesh(new CircleGeometry(radius, 160), options.floorMaterial);
  floor.name = "celestial-terrace-floor";
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = TERRACE_FLOOR_TOP;
  floor.receiveShadow = true;
  object.add(floor);

  const lip = new Mesh(new LatheGeometry(lipProfile(radius), 160), options.stoneMaterial);
  lip.name = "celestial-terrace-drum";
  lip.receiveShadow = true;
  lip.castShadow = options.shadows;
  object.add(lip);

  let reflector: Reflector | null = null;
  if (options.reflections) {
    reflector = new Reflector(new CircleGeometry(radius, 96), {
      clipBias: 0.003,
      textureWidth: options.reflectionResolution,
      textureHeight: options.reflectionResolution,
      shader: REFLECTION_SHADER,
      multisample: 0,
    });
    const material = reflector.material as ShaderMaterial;
    material.transparent = true;
    material.depthWrite = false;
    reflector.name = "celestial-terrace-reflection";
    reflector.rotation.x = -Math.PI / 2;
    reflector.position.y = TERRACE_FLOOR_TOP + 0.0012;
    reflector.renderOrder = 1;
    object.add(reflector);
  }

  function layout(): void {
    rim.value = radius;
    floor.geometry.dispose();
    floor.geometry = new CircleGeometry(radius, Math.min(256, Math.max(96, Math.round(radius * 18))));
    lip.geometry.dispose();
    lip.geometry = new LatheGeometry(lipProfile(radius), Math.min(256, Math.max(96, Math.round(radius * 18))));
    if (reflector) {
      reflector.geometry.dispose();
      reflector.geometry = new CircleGeometry(radius, 96);
      (reflector.material as ShaderMaterial).uniforms.uRim!.value = radius;
    }
  }
  layout();

  return {
    object,
    get radius() {
      return radius;
    },
    rim,
    setRadius(next) {
      if (next === radius) return;
      radius = next;
      layout();
    },
    update() {},
    dispose() {
      floor.geometry.dispose();
      lip.geometry.dispose();
      if (reflector) {
        reflector.geometry.dispose();
        (reflector.material as ShaderMaterial).dispose();
        reflector.getRenderTarget().dispose();
      }
      object.clear();
    },
  };
}
