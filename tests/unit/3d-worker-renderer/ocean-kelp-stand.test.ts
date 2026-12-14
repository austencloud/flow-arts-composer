import { describe, expect, it } from "vitest";
import {
  BoxGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  MeshStandardMaterial,
  Quaternion,
  ShaderLib,
  Vector3,
  type WebGLProgramParametersWithUniforms,
} from "three";
import {
  createOceanKelpBladeGeometry,
  OCEAN_KELP_PLANT_HEIGHT,
  OCEAN_KELP_VARIANTS,
  replaceOceanKelpStand,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-kelp-stand.js";
import {
  oceanReefPieceId,
  prepareOceanReefMaterial,
} from "#lib/shared/3d/environments/worlds/ocean/ocean-reef.js";

/**
 * A stand-in for the far reef file's kelp: positions quantized to -1..1, so
 * each instance's scale carries half its height, under a scaled and turned
 * file root, as the glTF loader hands it over.
 */
function farReef(plants: { x: number; z: number; height: number; yaw: number }[]) {
  const root = new Group();
  root.position.set(0, -0.5, 0);
  root.scale.setScalar(1.3);
  root.quaternion.setFromAxisAngle(new Vector3(0, 1, 0), 0.4);
  const material = new MeshStandardMaterial();
  material.name = "OR_kelp_giant_far_1";
  const kelp = new InstancedMesh(new BoxGeometry(2, 2, 2), material, plants.length);
  const rock = new InstancedMesh(new BoxGeometry(2, 2, 2), new MeshStandardMaterial({ name: "OR_boulder_far" }), 1);
  plants.forEach((plant, i) => {
    kelp.setMatrixAt(
      i,
      new Matrix4().compose(
        new Vector3(plant.x, plant.height / 2, plant.z),
        new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), plant.yaw),
        new Vector3(0.6, plant.height / 2, 0.6)
      )
    );
  });
  root.add(kelp, rock);
  return { root, kelp, rock };
}

const isKelp = (mesh: InstancedMesh) =>
  oceanReefPieceId((mesh.material as MeshStandardMaterial).name) === "kelp_giant";

describe("the Ocean's kelp stand", () => {
  it("stands a blade plant on each library plant's foot, at its height and turn", () => {
    const plants = Array.from({ length: 7 }, (_, i) => ({
      x: 20 + i * 1.5,
      z: -6 + i,
      height: 6 + i * 0.5,
      yaw: i * 0.7,
    }));
    const { root, kelp, rock } = farReef(plants);
    const scene = new Group();
    scene.add(root);
    // The holder takes the file root's place, as the far reef sets it up.
    const holder = new Group();
    holder.position.copy(root.position);
    holder.quaternion.copy(root.quaternion);
    holder.scale.copy(root.scale);
    scene.add(holder);
    let prepared = 0;
    const stand = replaceOceanKelpStand(root, holder, isKelp, () => prepared++);

    expect(kelp.visible).toBe(false);
    expect(rock.visible).toBe(true);
    expect(prepared).toBe(1);
    expect(stand).toHaveLength(OCEAN_KELP_VARIANTS);
    expect(stand.reduce((sum, mesh) => sum + mesh.count, 0)).toBe(plants.length);
    scene.updateMatrixWorld(true);

    plants.forEach((plant, i) => {
      const mesh = stand[i % OCEAN_KELP_VARIANTS]!;
      const placed = new Matrix4();
      mesh.getMatrixAt(Math.floor(i / OCEAN_KELP_VARIANTS), placed);
      // Compare in the scene's space: foot on foot, top at the library top.
      const toScene = new Matrix4().multiplyMatrices(mesh.matrixWorld, placed);
      const library = new Matrix4();
      kelp.getMatrixAt(i, library);
      const libraryToScene = new Matrix4().multiplyMatrices(kelp.matrixWorld, library);
      const foot = new Vector3(0, -1, 0).applyMatrix4(libraryToScene);
      const top = new Vector3(0, 1, 0).applyMatrix4(libraryToScene);
      expect(new Vector3(0, 0, 0).applyMatrix4(toScene).distanceTo(foot), `foot ${i}`).toBeLessThan(1e-5);
      const ownTop = new Vector3(0, OCEAN_KELP_PLANT_HEIGHT, 0).applyMatrix4(toScene);
      expect(ownTop.distanceTo(top), `top ${i}`).toBeLessThan(1e-4);
      // Its blades face the way the library plant faced.
      const across = new Vector3(1, 0, 0).transformDirection(toScene);
      const libraryAcross = new Vector3(1, 0, 0).transformDirection(libraryToScene);
      expect(across.dot(libraryAcross), `turn ${i}`).toBeGreaterThan(0.9999);
    });
  });

  it("builds clean blades: finite normals, coloured, a full plant tall", () => {
    for (let seed = 1; seed <= OCEAN_KELP_VARIANTS; seed++) {
      const geometry = createOceanKelpBladeGeometry(seed);
      const normals = geometry.getAttribute("normal").array;
      // A strip whose side fell along its own direction gives NaN normals,
      // drawn black or not at all.
      expect(Array.from(normals).every(Number.isFinite), `seed ${seed}`).toBe(true);
      expect(geometry.getAttribute("color").count).toBe(geometry.getAttribute("position").count);
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      expect(box.min.y).toBeGreaterThan(-0.5);
      expect(box.max.y).toBeGreaterThan(OCEAN_KELP_PLANT_HEIGHT * 0.78);
      expect(box.max.y).toBeLessThan(OCEAN_KELP_PLANT_HEIGHT * 1.15);
      // The same seed builds the same plant, so the stand never changes between visits.
      expect(createOceanKelpBladeGeometry(seed).getAttribute("position").array).toEqual(
        geometry.getAttribute("position").array
      );
    }
  });

  it("gives the blades the reef's sway and sun-through", () => {
    const { root } = farReef([{ x: 25, z: 0, height: 8, yaw: 0 }]);
    const holder = new Group();
    let material: MeshStandardMaterial | null = null;
    replaceOceanKelpStand(root, holder, isKelp, (m) => {
      material = m as MeshStandardMaterial;
      prepareOceanReefMaterial(m, { uReefFade: { value: 1 } });
    });
    const shader = {
      vertexShader: ShaderLib.physical.vertexShader,
      fragmentShader: ShaderLib.physical.fragmentShader,
      uniforms: {},
      defines: {},
    } as unknown as WebGLProgramParametersWithUniforms;
    material!.onBeforeCompile(shader, undefined as never);
    expect(shader.defines).toHaveProperty("OR_SWAY");
    expect(shader.defines).toHaveProperty("OR_KELP");
    expect(material!.vertexColors).toBe(true);
  });
});
