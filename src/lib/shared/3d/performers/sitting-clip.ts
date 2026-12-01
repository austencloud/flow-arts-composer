/**
 * The shared sitting clip: loaded once from its glTF file and remapped onto
 * any Mixamo character's bones. The village's chair sitters, the Flow Fest
 * jam's crowd and the seated audience all sit through this.
 *
 * The clip file is converted from Mixamo's FBX in Blender
 * (scripts/blender-convert-sitting-clip.py), like the locomotion pack: its
 * bones hang under an `Armature` node scaled 0.01 and turned a quarter about
 * x, so the pelvis tracks are in centimetres in a z-up frame. The remap folds
 * that node into the pelvis rotation and position, which leaves them in
 * metres, y-up, the frame every character's hips move in. Every other bone's
 * rotation is relative to its parent and carries over as it is.
 */

import {
  AnimationClip,
  Matrix4,
  Quaternion,
  QuaternionKeyframeTrack,
  Vector3,
  VectorKeyframeTrack,
  type Bone,
  type KeyframeTrack,
  type Object3D,
} from "three";
import {
  GLTFLoader,
  type GLTF,
} from "three/examples/jsm/loaders/GLTFLoader.js";

/** A loaded sitting clip and the skeleton it was authored on. */
export interface SittingClipSource {
  clip: AnimationClip;
  /** The clip file's scene: its armature node and bones, no mesh. */
  root: Object3D;
}

const loader = new GLTFLoader();
const cache = new Map<string, Promise<SittingClipSource>>();

/** Fetch and parse a sitting clip; one request per URL, retried after a failure. */
export function loadSittingClip(url: string): Promise<SittingClipSource> {
  let pending = cache.get(url);
  if (!pending) {
    pending = loader.loadAsync(url).then((gltf: GLTF) => {
      const clip = gltf.animations[0];
      if (!clip) throw new Error(`[sitting-clip] ${url} has no clip`);
      return { clip, root: gltf.scene };
    });
    cache.set(url, pending);
    const attempt = pending;
    void attempt.catch(() => {
      if (cache.get(url) === attempt) cache.delete(url);
    });
  }
  return pending;
}

/**
 * Every bone name in a model. Not one mesh's skeleton: in several characters
 * the first skinned mesh is the eyelashes or the shoes, bound to a handful of
 * bones with no arms and sometimes no hips.
 */
export function boneNames(root: Object3D): Set<string> {
  const names = new Set<string>();
  root.traverse((child) => {
    if ((child as Bone).isBone) names.add(child.name);
  });
  return names;
}

/** What comes before "Hips" in a rig's bone names ("mixamorig", "mixamorig1", ""). */
export function bonePrefix(names: Iterable<string>): string {
  for (const name of names) {
    const at = name.indexOf("Hips");
    if (at !== -1) return name.slice(0, at);
  }
  return "";
}

/** The pelvis's parent, relative to the clip file's scene. */
function hipsParentMatrix(source: Object3D, hipsName: string): Matrix4 {
  source.updateMatrixWorld(true);
  const hips = source.getObjectByName(hipsName);
  const parent = hips?.parent;
  if (!parent || parent === source) return new Matrix4();
  return new Matrix4()
    .copy(source.matrixWorld)
    .invert()
    .multiply(parent.matrixWorld);
}

/** Pelvis rotation keys turned by the clip's armature node. */
function foldRotation(
  track: KeyframeTrack,
  name: string,
  turn: Quaternion
): KeyframeTrack {
  const values = Float32Array.from(track.values);
  const q = new Quaternion();
  for (let i = 0; i < values.length; i += 4) {
    q.fromArray(values, i).premultiply(turn).toArray(values, i);
  }
  return new QuaternionKeyframeTrack(name, Array.from(track.times), Array.from(values));
}

/** Pelvis position keys carried through the clip's armature node, into metres. */
function foldPosition(
  track: KeyframeTrack,
  name: string,
  parent: Matrix4
): KeyframeTrack {
  const values = Float32Array.from(track.values);
  const p = new Vector3();
  for (let i = 0; i < values.length; i += 3) {
    p.fromArray(values, i).applyMatrix4(parent).toArray(values, i);
  }
  return new VectorKeyframeTrack(name, Array.from(track.times), Array.from(values));
}

/**
 * The sitting clip on this model's bones: every rotation, plus the pelvis
 * position so the hips drop to seat height. Bones the model lacks are left
 * out; the model's other bones keep their rest pose.
 */
export function sittingClipFor(
  model: Object3D,
  source: SittingClipSource
): AnimationClip {
  const names = boneNames(model);
  const modelPrefix = bonePrefix(names);
  const clipNames = boneNames(source.root);
  const clipPrefix = bonePrefix(clipNames);
  const hipsName = `${clipPrefix}Hips`;
  const parent = hipsParentMatrix(source.root, hipsName);
  const turn = new Quaternion().setFromRotationMatrix(
    new Matrix4().extractRotation(parent)
  );

  const tracks: KeyframeTrack[] = [];
  for (const track of source.clip.tracks) {
    const dot = track.name.lastIndexOf(".");
    if (dot === -1) continue;
    const bone = track.name.slice(0, dot);
    const property = track.name.slice(dot);
    const isHips = bone === hipsName;
    if (property === ".position" ? !isHips : property !== ".quaternion") continue;
    const core = bone.startsWith(clipPrefix) ? bone.slice(clipPrefix.length) : bone;
    const target = `${modelPrefix}${core}`;
    if (!names.has(target)) continue;
    const name = `${target}${property}`;
    if (isHips && property === ".position") {
      tracks.push(foldPosition(track, name, parent));
    } else if (isHips) {
      tracks.push(foldRotation(track, name, turn));
    } else {
      const cloned = track.clone();
      cloned.name = name;
      tracks.push(cloned);
    }
  }
  return new AnimationClip(
    source.clip.name || "sitting-idle",
    source.clip.duration,
    tracks
  );
}
