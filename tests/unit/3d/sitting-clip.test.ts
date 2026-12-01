/**
 * The seated audience's sitting clip, remapped the way the app remaps it.
 *
 * The clip used to be Mixamo's raw FBX, which three.js reads with its pelvis
 * tracks y-up in centimetres. The converted glTF keeps Blender's armature
 * node (a quarter turn about x, scale 0.01) above the pelvis, so a remap that
 * copied the pelvis tracks as they are would lay every sitter on their back
 * and lift them a hundred times too high. Nothing in a type check or a load
 * error shows that; these numbers do.
 */
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  AnimationMixer,
  Group,
  Vector3,
  type AnimationClip,
  type Bone,
  type Object3D,
} from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { SEATED_AUDIENCE_ANIMATION_URLS } from "#lib/shared/3d/config/seated-audience-assets.js";
import {
  bonePrefix,
  boneNames,
  sittingClipFor,
} from "#lib/shared/3d/performers/sitting-clip.js";

async function loadClipFile() {
  const url = SEATED_AUDIENCE_ANIMATION_URLS[0];
  const bytes = new Uint8Array(fs.readFileSync(path.join("static", url)));
  return new Promise<{ scene: Object3D; animations: AnimationClip[] }>(
    (resolve, reject) =>
      new GLTFLoader().parse(bytes.buffer, "", resolve as never, reject)
  );
}

/**
 * A character the way the cast is built: the clip's own skeleton in metres,
 * its pelvis straight under an unturned, unscaled root.
 */
function characterFrom(clipScene: Object3D): Group {
  const copy = clone(clipScene);
  let hips: Bone | undefined;
  copy.traverse((o) => {
    if (!hips && (o as Bone).isBone && o.name.endsWith("Hips")) hips = o as Bone;
  });
  const root = new Group();
  root.add(hips!);
  hips!.quaternion.identity();
  root.traverse((o) => {
    if ((o as Bone).isBone) o.position.multiplyScalar(0.01);
  });
  return root;
}

function bone(root: Object3D, core: string): Vector3 {
  const found = root.getObjectByName(`${bonePrefix(boneNames(root))}${core}`);
  if (!found) throw new Error(`no ${core}`);
  return found.getWorldPosition(new Vector3());
}

describe("sitting clip", () => {
  it("drives every bone's rotation and the pelvis position", async () => {
    const gltf = await loadClipFile();
    const character = characterFrom(gltf.scene);
    const clip = sittingClipFor(character, {
      clip: gltf.animations[0]!,
      root: gltf.scene,
    });
    const kinds = clip.tracks.map((t) => t.name.slice(t.name.lastIndexOf(".")));
    expect(kinds.filter((k) => k === ".quaternion")).toHaveLength(52);
    expect(clip.tracks.filter((t) => t.name.endsWith(".position")).map((t) => t.name)).toEqual([
      "mixamorigHips.position",
    ]);
  });

  it("sits upright at seat height through the whole loop", async () => {
    const gltf = await loadClipFile();
    const character = characterFrom(gltf.scene);
    const clip = sittingClipFor(character, {
      clip: gltf.animations[0]!,
      root: gltf.scene,
    });
    const mixer = new AnimationMixer(character);
    mixer.clipAction(clip).play();
    const step = clip.duration / 8;
    for (let i = 0; i < 8; i++) {
      mixer.update(i === 0 ? 0 : step);
      character.updateMatrixWorld(true);
      const hips = bone(character, "Hips");
      const head = bone(character, "Head");
      // Seated on the ground: the pelvis about 14 cm up, not a standing 1 m.
      expect(hips.y).toBeGreaterThan(0.08);
      expect(hips.y).toBeLessThan(0.25);
      // Upright: the head half a metre above the pelvis, nearly over it.
      expect(head.y - hips.y).toBeGreaterThan(0.45);
      expect(Math.hypot(head.x - hips.x, head.z - hips.z)).toBeLessThan(0.2);
      // Feet on the ground in front of the pelvis, one knee drawn up.
      for (const side of ["Left", "Right"]) {
        const foot = bone(character, `${side}Foot`);
        expect(foot.y).toBeLessThan(hips.y);
        expect(foot.z).toBeGreaterThan(hips.z + 0.2);
      }
      expect(bone(character, "LeftLeg").y).toBeGreaterThan(hips.y + 0.15);
    }
  });
});
