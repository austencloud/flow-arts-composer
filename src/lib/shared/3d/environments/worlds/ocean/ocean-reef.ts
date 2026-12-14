import {
  DoubleSide,
  DynamicDrawUsage,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type BufferGeometry,
  type Material,
  type Object3D,
  type WebGLProgramParametersWithUniforms,
} from "three";
import { replaceOceanKelpStand } from "./ocean-kelp-stand";
import { oceanSurgeUniforms } from "./ocean-plaza-materials";
import { OCEAN_WATER_GLSL, oceanWaterUniforms } from "./ocean-water-colour";

/**
 * The living reef (scripts/build-ocean-reef.py): real rock with coral on it.
 *
 * The near file holds templates, each an empty `OR_Template<Name>` whose
 * children share a handful of piece meshes. The runtime places templates
 * round the plaza's rim and draws every piece as one instanced mesh across
 * all of them, so six clusters, three columns and ten patches cost one draw
 * per piece, not one per copy. The far file is the fixed reef beyond 17 m,
 * already instanced by the pack step; it may arrive after the scene shows
 * and fades in through the water.
 *
 * Every reef surface is lit the same way: one roughness range, no glow, no
 * metal, no tint; its colour changes with distance only through the water.
 * Plants and fans bend in the plaza's one surge. Near the camera a piece
 * dissolves rather than filling the view, so an orbit that passes through
 * the reef never ends up looking at the inside of a rock.
 */

export const OCEAN_REEF_TEMPLATE_PREFIX = "OR_Template";

/** How far each swaying piece bends, metres of travel per metre of height^1.3. */
export const OCEAN_REEF_SWAY: Readonly<Record<string, number>> = {
  grass: 0.12,
  fan: 0.05,
  anemone: 0.08,
  kelp_giant: 0.06,
};

/** The piece a reef material belongs to: OR_brain, OR_brain_far, OR_kelp_giant_far_1, OR_fan.001. */
export function oceanReefPieceId(name: string): string | null {
  if (name === "OR_Stone" || name.startsWith("OR_Stone.")) return "stone_plaza";
  const match = /^OR_([a-z_]+?)(?:_far)?(?:_\d+)?(?:\.\d+)?$/.exec(name);
  return match ? match[1]! : null;
}

export interface OceanReefPlacement {
  /** Template node name in the near file. */
  template: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  /** Radians tipped about the piece's own X axis before the yaw. */
  tilt?: number;
}

export interface OceanReefSetUniforms {
  /** 0 to 1: the set dissolves in from nothing. */
  uReefFade: { value: number };
}

const REEF_VERTEX_HEAD = /* glsl */ `
  varying vec3 orWorld;
  uniform float uSurgeTime;
  uniform vec2 uSurgeDirection;
  uniform float uOrSway;
`;

/**
 * Bend with the surge: the push grows with height above the piece's foot,
 * in world metres, and is turned back into the piece's own frame.
 */
const REEF_SWAY_VERTEX = /* glsl */ `
  #ifdef OR_SWAY
  {
    #ifdef USE_INSTANCING
      mat4 orToWorld = modelMatrix * instanceMatrix;
    #else
      mat4 orToWorld = modelMatrix;
    #endif
    vec3 orBase = orToWorld[3].xyz;
    mat3 orBasis = mat3(orToWorld);
    float orHeight = max(0.0, transformed.y) * length(orBasis[1]);
    float orPhase = dot(orBase.xz, uSurgeDirection) * 0.12 + orBase.x * 0.7 + orBase.z * 0.3;
    float orSurge = sin(uSurgeTime * 0.85 + orPhase) * 0.6
      + sin(uSurgeTime * 2.1 + orPhase * 2.3 + orHeight * 0.7) * 0.15;
    vec3 orPush = vec3(uSurgeDirection.x, 0.0, uSurgeDirection.y) * orSurge * uOrSway * pow(orHeight, 1.3);
    transformed += inverse(orBasis) * orPush;
  }
  #endif
`;

const REEF_WORLD_VERTEX = /* glsl */ `
  #ifdef USE_INSTANCING
    orWorld = (modelMatrix * instanceMatrix * vec4(transformed, 1.0)).xyz;
  #else
    orWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
  #endif
`;

const REEF_FRAGMENT_HEAD = /* glsl */ `
  varying vec3 orWorld;
  uniform float uReefFade;
  ${OCEAN_WATER_GLSL}
  float orHash(vec2 p) {
    p = fract(p * vec2(443.897, 441.423));
    p += dot(p, p.yx + 19.19);
    return fract((p.x + p.y) * p.x);
  }
`;

/**
 * Dissolve near the eye, and while the set fades in. Only what rises past
 * knee height can stand between the eye and the performer, so only that
 * dissolves at a distance, and then only within about two metres: a wider
 * band left the big rocks the widest orbit passes speckled with dots. The
 * low patches an orbit sweeps over stay whole and give way only when nearly
 * touched.
 */
const REEF_DISSOLVE = /* glsl */ `
  {
    float orDistance = distance(orWorld, cameraPosition);
    float orTall = smoothstep(0.7, 1.5, orWorld.y - uWaterGround);
    float orKeep = mix(smoothstep(0.35, 0.9, orDistance), smoothstep(0.9, 2.2, orDistance), orTall)
      * uReefFade;
    if (orKeep < 0.999 && orHash(floor(gl_FragCoord.xy)) > orKeep) discard;
  }
`;

/**
 * Kelp blades are thin and let the sun through: seen against the bright
 * water they glow olive-gold, more towards the surface, instead of standing
 * as near-black hatching.
 */
const KELP_THROUGH = /* glsl */ `
  #ifdef OR_KELP
  {
    float orLift = clamp((orWorld.y - uWaterGround) / 10.0, 0.0, 1.0);
    gl_FragColor.rgb += diffuseColor.rgb * vec3(1.0, 0.92, 0.55) * (0.45 + 0.75 * orLift);
  }
  #endif
`;

const patched = new WeakSet<Material>();

/**
 * Brings a library material into the reef's shared conditions. Materials
 * are cached with the model, so this runs once per material; the uniforms
 * it binds are the page-wide water and surge sets plus the set's fade.
 */
export function prepareOceanReefMaterial(
  material: Material,
  setUniforms: OceanReefSetUniforms
): void {
  if (patched.has(material) || !(material instanceof MeshStandardMaterial)) return;
  patched.add(material);
  const piece = oceanReefPieceId(material.name) ?? "";
  const sway = OCEAN_REEF_SWAY[piece] ?? 0;
  material.emissive.setRGB(0, 0, 0);
  material.emissiveMap = null;
  material.metalness = 0;
  material.metalnessMap = null;
  material.envMap = null;
  if (!material.roughnessMap) material.roughness = 0.85;
  if (sway > 0) material.side = DoubleSide;
  material.userData.oceanReefPiece = piece;
  const own = { uOrSway: { value: sway } };
  const kelp = piece === "kelp_giant";
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    Object.assign(shader.uniforms, oceanWaterUniforms, oceanSurgeUniforms, own, setUniforms);
    if (sway > 0) shader.defines = { ...shader.defines, OR_SWAY: "" };
    if (kelp) shader.defines = { ...shader.defines, OR_KELP: "" };
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", `#include <common>\n${REEF_VERTEX_HEAD}`)
      .replace("#include <begin_vertex>", `#include <begin_vertex>\n${REEF_SWAY_VERTEX}`)
      .replace("#include <project_vertex>", `${REEF_WORLD_VERTEX}\n#include <project_vertex>`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", `#include <common>\n${REEF_FRAGMENT_HEAD}`)
      .replace("#include <clipping_planes_fragment>", `#include <clipping_planes_fragment>\n${REEF_DISSOLVE}`)
      .replace(
        "#include <roughnessmap_fragment>",
        "#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor, 0.62, 0.95);"
      )
      // Before the tone map and output conversion, like the dome: see the
      // plaza materials for why the fog slot is too late.
      .replace(
        "#include <tonemapping_fragment>",
        `${KELP_THROUGH}\ngl_FragColor.rgb = oceanWaterApply(gl_FragColor.rgb, orWorld);\n#include <tonemapping_fragment>`
      )
      .replace("#include <fog_fragment>", "");
  };
  material.customProgramCacheKey = () => `ocean-reef-${sway > 0 ? "sway" : "still"}${kelp ? "-kelp" : ""}`;
  material.needsUpdate = true;
}

interface TemplatePart {
  key: string;
  geometry: BufferGeometry;
  material: Material | Material[];
  /** Relative to the template's own origin. */
  local: Matrix4;
}

/** The parts of each template in the near file, relative to its root. */
export function readOceanReefTemplates(near: Object3D): Map<string, TemplatePart[]> {
  near.updateMatrixWorld(true);
  const templates = new Map<string, TemplatePart[]>();
  for (const root of near.children) {
    if (!root.name.startsWith(OCEAN_REEF_TEMPLATE_PREFIX)) continue;
    const inverse = root.matrixWorld.clone().invert();
    const parts: TemplatePart[] = [];
    root.traverse((object) => {
      if (!(object instanceof Mesh) || object instanceof InstancedMesh) return;
      const material = object.material as Material | Material[];
      const materialKey = Array.isArray(material)
        ? material.map((entry) => entry.uuid).join("+")
        : material.uuid;
      parts.push({
        key: `${object.geometry.uuid}|${materialKey}`,
        geometry: object.geometry,
        material,
        local: inverse.clone().multiply(object.matrixWorld),
      });
    });
    templates.set(root.name, parts);
  }
  return templates;
}

export interface OceanReefNear {
  object: Group;
  /** Instanced meshes, one per piece across every placed template. */
  readonly meshes: readonly InstancedMesh[];
  layout(placements: readonly OceanReefPlacement[]): void;
  setShadows(enabled: boolean): void;
  /** Advance a late set's fade-in; true while still fading. */
  update(deltaSeconds: number): boolean;
  dispose(): void;
}

export interface OceanReefNearOptions {
  /** A set that arrives after the reveal: it dissolves in from the water. */
  late?: boolean;
  /** With late: start invisible (false on a return trip, when it is cached). */
  fadeIn?: boolean;
}

/** Seconds the late near set takes to dissolve in. */
export const OCEAN_REEF_NEAR_FADE_SECONDS = 1.4;

/**
 * The near reef: one instanced mesh per piece, sized for the placements the
 * layout will ask for (their number never changes as the stage grows).
 */
export function createOceanReefNear(
  near: Object3D,
  placements: readonly OceanReefPlacement[],
  /** A runtime material to use in place of a piece's own (the plaza stone). */
  materialFor: (piece: string) => Material | undefined = () => undefined,
  options: OceanReefNearOptions = {}
): OceanReefNear {
  const late = options.late === true;
  const fade = late ? nearFade : nearSet;
  if (late) nearFade.uReefFade.value = options.fadeIn ? 0 : 1;
  const templates = readOceanReefTemplates(near);
  const counts = new Map<string, { part: TemplatePart; count: number }>();
  for (const placement of placements) {
    for (const part of templates.get(placement.template) ?? []) {
      const entry = counts.get(part.key) ?? { part, count: 0 };
      entry.count += 1;
      counts.set(part.key, entry);
    }
  }
  const object = new Group();
  object.name = "OceanReefNear";
  const meshes = new Map<string, InstancedMesh>();
  for (const [key, { part, count }] of counts) {
    const materials = Array.isArray(part.material) ? part.material : [part.material];
    const piece = oceanReefPieceId(materials[0]!.name) ?? "piece";
    const replacement = materialFor(piece);
    if (!replacement) {
      for (const material of materials) prepareOceanReefMaterial(material, fade);
    }
    const mesh = new InstancedMesh(part.geometry, replacement ?? part.material, count);
    mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    mesh.name = `OceanReef-${piece}`;
    mesh.receiveShadow = true;
    meshes.set(key, mesh);
    object.add(mesh);
  }

  const placementMatrix = new Matrix4();
  const instance = new Matrix4();
  const rotation = new Quaternion();
  const up = new Vector3(0, 1, 0);
  const across = new Vector3(1, 0, 0);
  const tipped = new Quaternion();
  const position = new Vector3();
  const scale = new Vector3();
  const cursor = new Map<string, number>();

  function layout(next: readonly OceanReefPlacement[]): void {
    cursor.clear();
    for (const placement of next) {
      rotation.setFromAxisAngle(up, placement.yaw);
      if (placement.tilt) rotation.multiply(tipped.setFromAxisAngle(across, placement.tilt));
      position.set(placement.x, placement.y, placement.z);
      scale.setScalar(placement.scale);
      placementMatrix.compose(position, rotation, scale);
      for (const part of templates.get(placement.template) ?? []) {
        const mesh = meshes.get(part.key);
        if (!mesh) continue;
        const index = cursor.get(part.key) ?? 0;
        if (index >= mesh.count) continue;
        instance.multiplyMatrices(placementMatrix, part.local);
        mesh.setMatrixAt(index, instance);
        cursor.set(part.key, index + 1);
      }
    }
    for (const mesh of meshes.values()) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.computeBoundingBox();
    }
  }

  layout(placements);

  return {
    object,
    meshes: [...meshes.values()],
    layout,
    setShadows(enabled) {
      for (const mesh of meshes.values()) mesh.castShadow = enabled;
    },
    update(deltaSeconds) {
      if (!late || nearFade.uReefFade.value >= 1) return false;
      nearFade.uReefFade.value = Math.min(
        1,
        nearFade.uReefFade.value + deltaSeconds / OCEAN_REEF_NEAR_FADE_SECONDS
      );
      return nearFade.uReefFade.value < 1;
    },
    dispose() {
      // Geometry and materials stay with the cached model.
      for (const mesh of meshes.values()) mesh.dispose();
      object.clear();
    },
  };
}

export interface OceanReefFar {
  object: Group;
  /** Advance the fade-in; true while still fading. */
  update(deltaSeconds: number): boolean;
  dispose(): void;
}

/** Seconds the far reef takes to come up out of the water. */
export const OCEAN_REEF_FAR_FADE_SECONDS = 1.8;

/** The fixed reef, dissolving in from the water once it has arrived. */
export function createOceanReefFar(far: Object3D, fadeIn: boolean): OceanReefFar {
  const object = new Group();
  object.name = "OceanReefFar";
  far.traverse((node) => {
    if (!(node instanceof Mesh)) return;
    node.castShadow = false;
    node.receiveShadow = true;
    const materials = Array.isArray(node.material) ? node.material : [node.material];
    for (const material of materials) {
      // A far material may already serve a previous visit: give this
      // visit's fade to it by value rather than rebinding.
      prepareOceanReefMaterial(material, farFade);
    }
  });
  farFade.uReefFade.value = fadeIn ? 0 : 1;
  object.add(far);
  // The kelp stand, redrawn from broad blades (see ocean-kelp-stand.ts), in
  // a holder that stands where the file's root does.
  const kelpHolder = new Group();
  kelpHolder.name = "OceanKelpStand";
  kelpHolder.position.copy(far.position);
  kelpHolder.quaternion.copy(far.quaternion);
  kelpHolder.scale.copy(far.scale);
  const kelp = replaceOceanKelpStand(
    far,
    kelpHolder,
    (mesh) => {
      const material = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      return oceanReefPieceId(material?.name ?? "") === "kelp_giant";
    },
    (material) => prepareOceanReefMaterial(material, farFade)
  );
  object.add(kelpHolder);
  return {
    object,
    update(deltaSeconds) {
      if (farFade.uReefFade.value >= 1) return false;
      farFade.uReefFade.value = Math.min(
        1,
        farFade.uReefFade.value + deltaSeconds / OCEAN_REEF_FAR_FADE_SECONDS
      );
      return farFade.uReefFade.value < 1;
    },
    dispose() {
      object.remove(far);
      for (const mesh of kelp) mesh.dispose();
    },
  };
}

/** Each set's fade, shared by its cached materials across visits. */
const nearSet: OceanReefSetUniforms = { uReefFade: { value: 1 } };
const nearFade: OceanReefSetUniforms = { uReefFade: { value: 1 } };
const farFade: OceanReefSetUniforms = { uReefFade: { value: 1 } };
