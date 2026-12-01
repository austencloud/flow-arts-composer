import {
  CircleGeometry,
  Color,
  DoubleSide,
  Group,
  InstancedMesh,
  LatheGeometry,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Object3D,
  Quaternion,
  Vector2,
  Vector3,
  BufferGeometry,
  Float32BufferAttribute,
} from "three";

import { STAGE_DIRECTION_CUE_ROLE } from "../../domain/stage-direction-cues";
import { AUTUMN_CLEARING_LAYOUT } from "./autumn-clearing-layout";
import { createAutumnLeafGeometry } from "./autumn-leaf-shape";

/**
 * The dance floor: a round floor of weathered boards set flush into the
 * clearing, with real grain, gaps, a few replaced boards and a low rim.
 * Fallen leaves gather along its edge and in drifts away from the centre.
 *
 * Board size, grain and the rim's profile are in metres, so a larger cast
 * gets a larger floor of the same boards rather than a stretched one.
 */
export const AUTUMN_FLOOR_TOP = 0.035;
const RIM_WIDTH = 0.16;
const RIM_HEIGHT = 0.07;
const DRIFT_LEAVES = 150;
const MINIMUM_RADIUS = 3.2;

export interface AutumnFloor {
  object: Group;
  readonly radius: number;
  setStage(width: number, depth: number, zOffset: number): void;
  setGroundY(groundY: number): void;
  dispose(): void;
}

export function autumnFloorRadius(width = 6, depth = 6): number {
  return Math.max(MINIMUM_RADIUS, Math.max(width, depth) / 2 + 0.35);
}

const BOARD_CHUNK = /* glsl */ `
  float floorHash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }
  float floorNoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(floorHash(i), floorHash(i + vec2(1.0, 0.0)), f.x),
               mix(floorHash(i + vec2(0.0, 1.0)), floorHash(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float floorFbm(vec2 p) {
    float total = 0.0;
    float amplitude = 0.5;
    for (int i = 0; i < 4; i++) {
      total += floorNoise(p) * amplitude;
      p *= 2.11;
      amplitude *= 0.5;
    }
    return total;
  }
`;

function createDeckMaterial(radius: { value: number }): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name: "Autumn Floor Boards",
    color: new Color("#ffffff"),
    roughness: 0.86,
  });
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uFloorRadius = radius;
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uFloorRadius;
        varying vec2 vFloor;`
      )
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        vFloor = position.xy * uFloorRadius;`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform float uFloorRadius;
        varying vec2 vFloor;
        ${BOARD_CHUNK}`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          // Boards run across the view, 15 cm wide, in staggered lengths.
          float boardWidth = 0.15;
          float row = floor(vFloor.y / boardWidth);
          float across = fract(vFloor.y / boardWidth);
          float boardLength = 1.6 + floorHash(vec2(row, 3.0)) * 1.4;
          float shift = floorHash(vec2(row, 7.0)) * boardLength;
          float column = floor((vFloor.x + shift) / boardLength);
          float along = fract((vFloor.x + shift) / boardLength);
          vec2 board = vec2(row, column);
          float id = floorHash(board);

          // Weathered grey-brown oak; a few boards replaced with newer wood.
          vec3 weathered = mix(vec3(0.33, 0.25, 0.18), vec3(0.42, 0.34, 0.25), id);
          float replaced = step(0.93, floorHash(board + 11.0));
          vec3 wood = mix(weathered, vec3(0.56, 0.36, 0.2), replaced);

          // Grain: long streaks along the board with the odd knot.
          float grain = floorFbm(vec2((vFloor.x + id * 17.0) * 1.6, across * 9.0 + id * 5.0));
          float fine = floorNoise(vec2(vFloor.x * 22.0 + id * 31.0, across * 40.0));
          wood *= 0.78 + 0.34 * grain + 0.08 * (fine - 0.5);
          vec2 knotCentre = vec2(fract(id * 7.3) * 0.8 + 0.1, 0.35 + fract(id * 3.1) * 0.3);
          float knot = 1.0 - smoothstep(0.0, 0.06, length(vec2((along - knotCentre.x) * boardLength, (across - knotCentre.y) * boardWidth)));
          wood *= 1.0 - knot * step(0.6, id) * 0.45;

          // Gaps between boards and at the butt joints, dark and slightly worn.
          float sideGap = smoothstep(0.0, 0.045, across) * smoothstep(1.0, 0.955, across);
          float endGap = smoothstep(0.0, 0.006, along * boardLength) * smoothstep(boardLength, boardLength - 0.006, along * boardLength);
          float gap = sideGap * endGap;
          wood = mix(vec3(0.05, 0.035, 0.025), wood, gap);
          // Nails where the boards cross the joists.
          float joist = abs(fract(vFloor.x / 0.6) - 0.5) * 0.6;
          float nail = 1.0 - smoothstep(0.006, 0.011, length(vec2(joist, (across - 0.5) * boardWidth)));
          wood = mix(wood, vec3(0.12, 0.1, 0.09), nail * 0.8);

          // Weather: darker, damper towards the rim; scuffed paler in the
          // middle where the dancing happens.
          float r = length(vFloor) / uFloorRadius;
          wood *= mix(1.04, 0.82, smoothstep(0.55, 1.0, r));
          wood = mix(wood, wood * vec3(1.06, 1.04, 1.0), (1.0 - smoothstep(0.0, 0.5, r)) * 0.4);
          diffuseColor.rgb = wood;
        }`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = 0.8;`
      );
  };
  material.customProgramCacheKey = () => "autumn-floor-boards-v1";
  return material;
}

function rimGeometry(radius: number): BufferGeometry {
  // A low rounded kerb of the same boards, set just proud of the deck.
  const profile = [
    new Vector2(radius - 0.01, -0.05),
    new Vector2(radius - 0.01, AUTUMN_FLOOR_TOP + 0.01),
    new Vector2(radius + RIM_WIDTH * 0.15, AUTUMN_FLOOR_TOP + RIM_HEIGHT * 0.85),
    new Vector2(radius + RIM_WIDTH * 0.5, AUTUMN_FLOOR_TOP + RIM_HEIGHT),
    new Vector2(radius + RIM_WIDTH * 0.85, AUTUMN_FLOOR_TOP + RIM_HEIGHT * 0.8),
    new Vector2(radius + RIM_WIDTH, 0.0),
    new Vector2(radius + RIM_WIDTH + 0.02, -0.06),
  ];
  return new LatheGeometry(profile, 160);
}

/** Trampled bare earth round the floor: a band of fixed width in metres. */
const EARTH_WIDTH = AUTUMN_CLEARING_LAYOUT.floorEdge.trampledEarthWidth;

function earthBandGeometry(radius: number): BufferGeometry {
  const segments = 180;
  const rings = 5;
  const inner = radius + RIM_WIDTH - 0.02;
  const positions: number[] = [];
  const colours: number[] = [];
  const indices: number[] = [];
  for (let ring = 0; ring <= rings; ring += 1) {
    const t = ring / rings;
    for (let segment = 0; segment <= segments; segment += 1) {
      const a = (segment / segments) * Math.PI * 2;
      // A ragged outer edge, the same in metres at any floor size.
      const ragged = Math.sin(a * radius * 1.7) * 0.18 + Math.sin(a * radius * 4.3 + 1.3) * 0.1;
      const r = inner + t * (EARTH_WIDTH + ragged);
      positions.push(Math.cos(a) * r, 0, Math.sin(a) * r);
      const fade = 1 - t;
      colours.push(0.16, 0.105, 0.065, 0.78 * fade * fade * (3 - 2 * fade));
    }
  }
  const row = segments + 1;
  for (let ring = 0; ring < rings; ring += 1) {
    for (let segment = 0; segment < segments; segment += 1) {
      const a = ring * row + segment;
      const b = a + row;
      indices.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new Float32BufferAttribute(colours, 4));
  geometry.setAttribute(
    "normal",
    new Float32BufferAttribute(positions.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3)
  );
  geometry.setIndex(indices);
  return geometry;
}

function seeded(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function createAutumnFloor(options: {
  groundY: number;
  width?: number;
  depth?: number;
  zOffset?: number;
  showDirectionCues?: boolean;
}): AutumnFloor {
  const object = new Group();
  object.name = "autumn-floor";
  const radiusUniform = {
    value: autumnFloorRadius(options.width, options.depth),
  };

  const deckGeometry = new CircleGeometry(1, 128);
  const deckMaterial = createDeckMaterial(radiusUniform);
  const deck = new Mesh(deckGeometry, deckMaterial);
  deck.name = "autumn-floor-deck";
  deck.rotation.x = -Math.PI / 2;
  deck.position.y = AUTUMN_FLOOR_TOP;
  deck.receiveShadow = true;

  const rimMaterial = new MeshStandardMaterial({
    name: "Autumn Floor Rim",
    color: new Color("#4a3624"),
    roughness: 0.88,
  });
  let rimGeom = rimGeometry(radiusUniform.value);
  const rim = new Mesh(rimGeom, rimMaterial);
  rim.name = "autumn-floor-rim";
  rim.receiveShadow = true;
  rim.castShadow = true;

  const earthMaterial = new MeshStandardMaterial({
    name: "Autumn Trampled Earth",
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    roughness: 1,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -2,
  });
  let earthGeom = earthBandGeometry(radiusUniform.value);
  const earth = new Mesh(earthGeom, earthMaterial);
  earth.name = "autumn-floor-earth";
  earth.position.y = 0.004;
  earth.receiveShadow = true;
  earth.renderOrder = 1;

  // Fallen leaves drifted against the rim and in loose drifts on the boards,
  // never in the middle where the dancing happens.
  const leafGeometry = createAutumnLeafGeometry();
  const leafMaterial = new MeshStandardMaterial({
    name: "Autumn Floor Leaves",
    roughness: 0.85,
    side: DoubleSide,
  });
  const leaves = new InstancedMesh(leafGeometry, leafMaterial, DRIFT_LEAVES);
  leaves.name = "autumn-floor-leaves";
  leaves.receiveShadow = true;
  const random = seeded(7331);
  const palette = ["#b8421a", "#d4741f", "#e2a23a", "#8e2a14", "#a5652a"];
  // Each leaf keeps its own distance from the rim in metres (negative on the
  // boards), so a larger floor carries the same drifts at its new edge.
  const drift: { offset: number; angle: number; yaw: number; tilt: number; scale: number }[] = [];
  for (let index = 0; index < DRIFT_LEAVES; index += 1) {
    // Most hug the rim inside and out; some lie in two drifts on the boards.
    const lane = random();
    const angle =
      lane < 0.75
        ? random() * Math.PI * 2
        : (random() < 0.5 ? 2.3 : 4.1) + (random() - 0.5) * 0.7;
    const offset =
      lane < 0.55
        ? -(0.03 + random() * 0.3)
        : lane < 0.75
          ? RIM_WIDTH + 0.05 + random() * 0.55
          : -(0.3 + random() * 0.75);
    drift.push({
      offset,
      angle,
      yaw: random() * Math.PI * 2,
      tilt: (random() - 0.5) * 0.5,
      scale: 0.8 + random() * 0.6,
    });
    leaves.setColorAt(
      index,
      new Color(palette[Math.floor(random() * palette.length)]).multiplyScalar(
        0.7 + random() * 0.3
      )
    );
  }
  if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;

  // Direction cues: small burnt marks on the rim, tagged so a recording
  // hides them. Front (toward the default camera) is the strongest.
  const cueGeometry = new CircleGeometry(0.05, 20);
  const cueMaterial = new MeshStandardMaterial({
    name: "Autumn Floor Cue",
    color: new Color("#e7c07a"),
    emissive: new Color("#6a3c10"),
    emissiveIntensity: 0.4,
    roughness: 0.6,
  });
  const cues: { mesh: Mesh; angle: number }[] = [];
  for (const [name, angle, scale] of [
    ["autumn-floor-downstage-cue", Math.PI / 2, 1.3],
    ["autumn-floor-upstage-cue", -Math.PI / 2, 0.9],
    ["autumn-floor-right-cue", 0, 0.9],
    ["autumn-floor-left-cue", Math.PI, 0.9],
  ] as const) {
    const mesh = new Mesh(cueGeometry, cueMaterial);
    mesh.name = name;
    mesh.rotation.x = -Math.PI / 2;
    mesh.scale.setScalar(scale);
    mesh.userData.tka_role = STAGE_DIRECTION_CUE_ROLE;
    mesh.visible = options.showDirectionCues ?? true;
    cues.push({ mesh, angle });
  }

  const content = new Group();
  content.name = "autumn-floor-content";
  content.add(earth, deck, rim, leaves, ...cues.map(({ mesh }) => mesh));
  object.add(content);
  object.position.y = options.groundY;
  content.position.z = options.zOffset ?? 0;

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const euler = new Object3D();
  const scale = new Vector3();
  const position = new Vector3();

  function layout(): void {
    const radius = radiusUniform.value;
    deck.scale.set(radius, radius, 1);
    object.userData.radius = radius;
    drift.forEach((leaf, index) => {
      const distance = radius + leaf.offset;
      const onRim = leaf.offset > -0.01 && leaf.offset < RIM_WIDTH;
      position.set(
        Math.cos(leaf.angle) * distance,
        (onRim ? AUTUMN_FLOOR_TOP + RIM_HEIGHT : leaf.offset > 0 ? 0.012 : AUTUMN_FLOOR_TOP) + 0.006,
        Math.sin(leaf.angle) * distance
      );
      euler.rotation.set(-Math.PI / 2 + leaf.tilt, 0, leaf.yaw);
      quaternion.setFromEuler(euler.rotation);
      scale.setScalar(leaf.scale);
      matrix.compose(position, quaternion, scale);
      leaves.setMatrixAt(index, matrix);
    });
    leaves.instanceMatrix.needsUpdate = true;
    leaves.computeBoundingSphere();
    for (const cue of cues) {
      const distance = radius + RIM_WIDTH * 0.5;
      cue.mesh.position.set(
        Math.cos(cue.angle) * distance,
        AUTUMN_FLOOR_TOP + RIM_HEIGHT + 0.003,
        Math.sin(cue.angle) * distance
      );
    }
  }
  layout();

  return {
    object,
    get radius() {
      return radiusUniform.value;
    },
    setStage(width, depth, zOffset) {
      content.position.z = zOffset;
      const next = autumnFloorRadius(width, depth);
      if (Math.abs(next - radiusUniform.value) < 1e-6) return;
      radiusUniform.value = next;
      const previous = rimGeom;
      rimGeom = rimGeometry(next);
      rim.geometry = rimGeom;
      previous.dispose();
      const previousEarth = earthGeom;
      earthGeom = earthBandGeometry(next);
      earth.geometry = earthGeom;
      previousEarth.dispose();
      layout();
    },
    setGroundY(groundY) {
      object.position.y = groundY;
    },
    dispose() {
      deckGeometry.dispose();
      deckMaterial.dispose();
      rimGeom.dispose();
      rimMaterial.dispose();
      earthGeom.dispose();
      earthMaterial.dispose();
      leafGeometry.dispose();
      leafMaterial.dispose();
      leaves.dispose();
      cueGeometry.dispose();
      cueMaterial.dispose();
      object.clear();
    },
  };
}
