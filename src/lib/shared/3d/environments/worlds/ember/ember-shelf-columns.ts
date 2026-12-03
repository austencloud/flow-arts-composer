import {
  BufferGeometry,
  Color,
  DynamicDrawUsage,
  Float32BufferAttribute,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from "three";

import {
  EMBER_COLUMN_DEPTH,
  EMBER_COLUMN_RADIUS,
  EMBER_FIELD_OUTER_RADIUS,
  EMBER_LAVA_LIGHT_DIRECTION,
  EMBER_RIM_BAND,
  emberPostClusters,
  planEmberColumnField,
} from "./ember-shelf-layout";

/** Chamfer on each column's top edge: what the low lava light catches. */
const BEVEL = 0.045;

/**
 * One basalt column: a six-sided prism whose top sits at y = 0 and whose foot
 * is EMBER_COLUMN_DEPTH below, with a small chamfer round the top. Flat-shaded
 * faces, so each side and each chamfer catches the light on its own.
 */
export function createEmberColumnGeometry(): BufferGeometry {
  const a = EMBER_COLUMN_RADIUS;
  const inner = a - BEVEL;
  const corner = (radius: number, k: number, y: number): Vector3 => {
    // Pointy-top hexagon in the grid's own frame, matching emberCellCentre.
    const angle = Math.PI / 6 + (k * Math.PI) / 3;
    return new Vector3(Math.cos(angle) * radius, y, Math.sin(angle) * radius);
  };
  const positions: number[] = [];
  const push = (...vertices: Vector3[]) => {
    for (const v of vertices) positions.push(v.x, v.y, v.z);
  };
  const centre = new Vector3(0, 0, 0);
  for (let k = 0; k < 6; k += 1) {
    const top0 = corner(inner, k, 0);
    const top1 = corner(inner, k + 1, 0);
    const lip0 = corner(a, k, -BEVEL);
    const lip1 = corner(a, k + 1, -BEVEL);
    const foot0 = corner(a, k, -EMBER_COLUMN_DEPTH);
    const foot1 = corner(a, k + 1, -EMBER_COLUMN_DEPTH);
    // Top (counter-clockwise seen from above, so it faces up).
    push(centre, top1, top0);
    // Chamfer.
    push(top0, top1, lip1, top0, lip1, lip0);
    // Side.
    push(lip0, lip1, foot1, lip0, foot1, foot0);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

export interface EmberColumnField {
  object: Group;
  mesh: InstancedMesh;
  material: MeshStandardMaterial;
  /** Instances in use for the current rim. */
  readonly count: number;
  /** Re-lays the field and the rim posts for a new rim radius. */
  setRim(rimRadius: number): void;
  setShadows(cast: boolean): void;
  dispose(): void;
}

export interface EmberColumnFieldOptions {
  rimRadius: number;
  /** Broken columns stop this far out; the low tier keeps it short. */
  outerReach?: number;
  shadows: boolean;
}

/**
 * The basalt shelf: fitted column tops inside the rim, a ragged step-down
 * across the rim band, broken low columns beyond and a few tall posts left
 * standing. All one instanced mesh, re-laid whenever the stage grows.
 */
export function createEmberColumnField(
  options: EmberColumnFieldOptions
): EmberColumnField {
  const geometry = createEmberColumnGeometry();
  const material = createEmberColumnMaterial();
  const outerReach = options.outerReach;
  const capacityFor = (rim: number) =>
    planEmberColumnField(
      rim,
      outerReach === undefined ? EMBER_FIELD_OUTER_RADIUS : rim + outerReach
    ).length + 48;
  let capacity = capacityFor(Math.max(options.rimRadius, 8));
  let mesh = makeMesh(capacity);
  const object = new Group();
  object.name = "EmberBasaltShelf";
  object.add(mesh);
  let count = 0;

  function makeMesh(size: number): InstancedMesh {
    const instanced = new InstancedMesh(geometry, material, size);
    instanced.name = "EmberBasaltColumns";
    instanced.instanceMatrix.setUsage(DynamicDrawUsage);
    instanced.castShadow = options.shadows;
    instanced.receiveShadow = true;
    instanced.userData.tka_camera_collision = false;
    return instanced;
  }

  const matrix = new Matrix4();
  const quaternion = new Quaternion();
  const axis = new Vector3();
  const position = new Vector3();
  const scale = new Vector3();
  const colour = new Color();
  const dark = new Color("#383432");
  const ashy = new Color("#7d736b");

  function layout(rimRadius: number): void {
    const columns = planEmberColumnField(
      rimRadius,
      outerReach === undefined ? EMBER_FIELD_OUTER_RADIUS : rimRadius + outerReach
    );
    const posts = emberPostClusters(rimRadius).flat();
    const needed = columns.length + posts.length;
    if (needed > capacity) {
      object.remove(mesh);
      mesh.dispose();
      capacity = needed + 64;
      mesh = makeMesh(capacity);
      object.add(mesh);
    }
    let index = 0;
    for (const column of columns) {
      axis.set(Math.cos(column.tiltAxis), 0, Math.sin(column.tiltAxis));
      quaternion.setFromAxisAngle(axis, column.tilt);
      position.set(column.x, column.top, column.z);
      scale.set(column.scale, 1, column.scale);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
      colour.copy(dark).lerp(ashy, column.tone);
      mesh.setColorAt(index, colour);
      index += 1;
    }
    for (const post of posts) {
      // Clusters of columns that did not break away: taller, their tops
      // snapped at an angle, each its own tone.
      axis.set(Math.cos(post.tiltAxis), 0, Math.sin(post.tiltAxis));
      quaternion.setFromAxisAngle(axis, post.tilt);
      const depth = post.height + 0.9;
      position.set(post.x, post.height, post.z);
      scale.set(1, depth / EMBER_COLUMN_DEPTH, 1);
      matrix.compose(position, quaternion, scale);
      mesh.setMatrixAt(index, matrix);
      colour.copy(dark).lerp(ashy, post.tone);
      mesh.setColorAt(index, colour);
      index += 1;
    }
    count = index;
    mesh.count = index;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  layout(options.rimRadius);

  return {
    object,
    get mesh() {
      return mesh;
    },
    material,
    get count() {
      return count;
    },
    setRim(rimRadius) {
      layout(rimRadius);
    },
    setShadows(cast) {
      mesh.castShadow = cast;
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
      object.clear();
    },
  };
}

/** The rim band's width, re-exported for the floor tests. */
export const EMBER_COLUMN_RIM_BAND = EMBER_RIM_BAND;

/**
 * Dark basalt. Each column's tone comes from its instance colour; the shader
 * adds vesicles and grain from world position so no two tops repeat, and a
 * faint warmth on faces turned to the lava.
 */
export function createEmberColumnMaterial(): MeshStandardMaterial {
  const material = new MeshStandardMaterial({
    name: "EmberBasaltColumn",
    color: "#ffffff",
    roughness: 0.82,
    metalness: 0,
  });
  const lavaDirection = new Vector3().copy(EMBER_LAVA_LIGHT_DIRECTION);
  material.onBeforeCompile = (shader: WebGLProgramParametersWithUniforms) => {
    shader.uniforms.uLavaDirection = { value: lavaDirection };
    shader.vertexShader = shader.vertexShader
      .replace(
        "#include <common>",
        `#include <common>
        varying vec3 vEmberWorld;
        varying vec3 vEmberNormal;
        varying float vEmberShelfY;`
      )
      .replace(
        "#include <project_vertex>",
        `#include <project_vertex>
        {
          vec4 emberWorld = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            emberWorld = instanceMatrix * emberWorld;
          #endif
          vEmberShelfY = emberWorld.y;
          vEmberWorld = (modelMatrix * emberWorld).xyz;
          vec3 emberNormal = objectNormal;
          #ifdef USE_INSTANCING
            emberNormal = mat3(instanceMatrix) * emberNormal;
          #endif
          vEmberNormal = normalize(mat3(modelMatrix) * emberNormal);
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        "#include <common>",
        `#include <common>
        uniform vec3 uLavaDirection;
        varying vec3 vEmberWorld;
        varying vec3 vEmberNormal;
        varying float vEmberShelfY;
        float emberHash(vec2 p) {
          vec3 p3 = fract(vec3(p.xyx) * 0.1031);
          p3 += dot(p3, p3.yzx + 33.33);
          return fract((p3.x + p3.y) * p3.z);
        }
        float emberNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(emberHash(i), emberHash(i + vec2(1.0, 0.0)), f.x),
                     mix(emberHash(i + vec2(0.0, 1.0)), emberHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`
      )
      .replace(
        "#include <color_fragment>",
        `#include <color_fragment>
        {
          vec2 p = vEmberWorld.xz;
          float grain = emberNoise(p * 9.0) * 0.6 + emberNoise(p * 31.0) * 0.4;
          // Vesicles: small dark pits scattered over the tops.
          float pits = smoothstep(0.78, 0.9, emberNoise(p * 23.0 + 7.0));
          float up = smoothstep(0.6, 0.95, vEmberNormal.y);
          diffuseColor.rgb *= mix(1.0, 0.78 + grain * 0.4, up);
          diffuseColor.rgb *= 1.0 - pits * 0.45 * up;
          // Column sides are rougher and darker than the weathered tops.
          diffuseColor.rgb *= mix(0.62, 1.0, up);
        }`
      )
      .replace(
        "#include <roughnessmap_fragment>",
        `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (emberNoise(vEmberWorld.xz * 17.0) - 0.5) * 0.18, 0.55, 1.0);`
      )
      .replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        {
          // Radiant warmth on faces turned to the river, below the rim too,
          // where the key light's shadow map never reaches.
          float facing = max(dot(normalize(vEmberNormal), normalize(vec3(uLavaDirection.x, 0.15, uLavaDirection.z))), 0.0);
          float low = smoothstep(0.2, -1.2, vEmberShelfY);
          totalEmissiveRadiance += vec3(0.32, 0.07, 0.015) * facing * facing * (0.025 + low * 0.05);
          // The chamfers turned to the lava: a clear warm edge on every column.
          vec3 n = normalize(vEmberNormal);
          float chamfer = smoothstep(0.35, 0.55, n.y) * (1.0 - smoothstep(0.85, 0.95, n.y));
          float lavaSide = max(dot(normalize(n.xz + vec2(1e-4)), normalize(uLavaDirection.xz)), 0.0);
          totalEmissiveRadiance += vec3(0.9, 0.3, 0.07) * chamfer * lavaSide * lavaSide * 0.22;
        }`
      );
  };
  material.customProgramCacheKey = () => "ember-basalt-column-v2";
  return material;
}
