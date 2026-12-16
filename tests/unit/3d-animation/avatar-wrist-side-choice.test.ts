import { Bone, Quaternion, Vector3 } from "three";
import { describe, expect, it } from "vitest";
import { AvatarAnimator } from "../../../node_modules/@austencloud/scene-3d/src/lib/services/implementations/AvatarAnimator";
import type { BoneChain } from "../../../node_modules/@austencloud/scene-3d/src/lib/services/contracts/IAvatarSkeletonBuilder";

/**
 * Which side of its staff a hand sits on (card azar-01, 2026-12-15).
 *
 * With the knuckle line on the staff the hand can only roll round it. The
 * roll used to put the palm normal medial whatever the forearm did, so for
 * half of every AABB loop the wrist folded back 130 to 153 degrees and each
 * hand jumped sides twice a loop. The roll now lays the hand's long axis
 * along the forearm (least wrist bend), keeps that choice between frames and
 * turns onto a new side no faster than a hand can turn.
 */

type SideProbe = {
  leftGripAxisLocal: Vector3 | null;
  leftPalmLocal: Vector3 | null;
  leftPalmNormalLocal: Vector3 | null;
  leftGripLongitudinalLocal: Vector3 | null;
  leftPalmWorldLength: number;
  leftHandRestLocal: Quaternion | null;
  _bodyFrame: { lateral: Vector3 };
  wristSideDt: number;
  leftWristSide: { palm: Vector3; valid: boolean };
  computeSocketTarget: (
    side: "left" | "right",
    chain: BoneChain,
    gripPoint: Vector3,
    staffQuat?: Quaternion
  ) => Vector3;
  applyWristOrientation: (
    side: "left" | "right",
    chain: BoneChain,
    hand: { targetPosition: Vector3; wristRotation: Quaternion; weight: number },
    ikWeight: number
  ) => void;
  resetContactHistory: () => void;
};

// Hand frame: knuckle line (index to pinky) on local +Z, long axis (wrist to
// middle knuckle) on +X, palm normal +Y. The palm sits a little palmar.
const GRIP_AXIS = new Vector3(0, 0, 1);
const LONG_AXIS = new Vector3(1, 0, 0);
const PALM_NORMAL = new Vector3(0, 1, 0);
const PALM = new Vector3(0.06, 0.012, 0);
// A vertical staff, pinky end down.
const STAFF = new Quaternion();
const STAFF_PINKY = new Vector3(0, -1, 0);
const GRIP = new Vector3(0, 1.2, 0.3);

function shoulderAt(position: Vector3): BoneChain {
  const root = new Bone();
  const middle = new Bone();
  const effector = new Bone();
  root.position.copy(position);
  middle.position.set(0, 0, 0.25);
  effector.position.set(0, 0, 0.25);
  root.add(middle);
  middle.add(effector);
  root.updateMatrixWorld(true);
  return {
    root,
    middle,
    effector,
    totalLength: 0.5,
    upperLength: 0.25,
    lowerLength: 0.25,
    rootRestDir: new Vector3(0, 0, 1),
    middleRestDir: new Vector3(0, 0, 1),
  };
}

function createAnimator(): SideProbe {
  const animator = new AvatarAnimator(
    {} as never,
    {} as never
  ) as unknown as SideProbe;
  animator.leftGripAxisLocal = GRIP_AXIS.clone();
  animator.leftGripLongitudinalLocal = LONG_AXIS.clone();
  animator.leftPalmNormalLocal = PALM_NORMAL.clone();
  animator.leftPalmLocal = PALM.clone();
  animator.leftPalmWorldLength = PALM.length();
  // Medial for the left hand is +X.
  animator._bodyFrame.lateral.set(1, 0, 0);
  animator.wristSideDt = 1 / 60;
  return animator;
}

/** The hand's long axis in the world for a palm normal `n` on the staff. */
function worldLongAxis(n: Vector3): Vector3 {
  // Local frame (knuckle line, palm normal, knuckle x palm) = (Z, Y, -X), so
  // the long axis (+X) is minus the third axis: -(pinky x n).
  return new Vector3().crossVectors(STAFF_PINKY, n).negate().normalize();
}

function forearmAcrossStaff(shoulder: Vector3, wrist: Vector3): Vector3 {
  return wrist.clone().sub(shoulder).projectOnPlane(STAFF_PINKY).normalize();
}

const DEG = 180 / Math.PI;

describe("avatar wrist side of the staff", () => {
  it("lays the hand along the forearm instead of folding it back to face medial", () => {
    const animator = createAnimator();
    // Left shoulder outboard and behind: the reach comes in from the left,
    // so a medial palm would put the long axis back toward the body.
    const shoulder = new Vector3(-0.3, 1.4, 0);
    const chain = shoulderAt(shoulder);

    const wrist = animator
      .computeSocketTarget("left", chain, GRIP, STAFF)
      .clone();

    const forearm = forearmAcrossStaff(shoulder, wrist);
    const chosen = worldLongAxis(animator.leftWristSide.palm);
    expect(chosen.angleTo(forearm) * DEG).toBeLessThan(3);
    // The old medial roll at this reach: the hand bent back past 90.
    const medial = worldLongAxis(new Vector3(1, 0, 0));
    expect(medial.angleTo(forearm) * DEG).toBeGreaterThan(90);
    // The palm, not the wrist, still lands on the grip.
    expect(wrist.distanceTo(GRIP)).toBeCloseTo(PALM.length(), 6);
  });

  it("turns onto a new side no faster than a hand turns, then settles on it", () => {
    const animator = createAnimator();
    const chain = shoulderAt(new Vector3(-0.3, 1.4, 0));
    animator.computeSocketTarget("left", chain, GRIP, STAFF);
    const before = animator.leftWristSide.palm.clone();

    // The forearm now comes from the other side: the least-bend side is
    // about half a turn away.
    const other = new Vector3(0.3, 1.4, 0.6);
    chain.root.position.copy(other);
    chain.root.updateMatrixWorld(true);
    const perFrame: number[] = [];
    let last = before.clone();
    for (let frame = 0; frame < 40; frame++) {
      animator.computeSocketTarget("left", chain, GRIP, STAFF);
      const now = animator.leftWristSide.palm.clone();
      perFrame.push(now.angleTo(last) * DEG);
      last = now;
    }

    // 360 degrees a second at 60 frames a second.
    expect(Math.max(...perFrame)).toBeLessThanOrEqual(6 + 1e-6);
    expect(perFrame[0]).toBeGreaterThan(5);
    expect(last.angleTo(before) * DEG).toBeGreaterThan(90);
    const wrist = animator.computeSocketTarget("left", chain, GRIP, STAFF).clone();
    const forearm = forearmAcrossStaff(other, wrist);
    expect(
      worldLongAxis(animator.leftWristSide.palm).angleTo(forearm) * DEG
    ).toBeLessThan(3);
  });

  it("lands straight on the least-bend side after a seek", () => {
    const animator = createAnimator();
    const chain = shoulderAt(new Vector3(-0.3, 1.4, 0));
    animator.computeSocketTarget("left", chain, GRIP, STAFF);

    const other = new Vector3(0.3, 1.4, 0.6);
    chain.root.position.copy(other);
    chain.root.updateMatrixWorld(true);
    animator.resetContactHistory();
    const wrist = animator.computeSocketTarget("left", chain, GRIP, STAFF).clone();

    const forearm = forearmAcrossStaff(other, wrist);
    expect(
      worldLongAxis(animator.leftWristSide.palm).angleTo(forearm) * DEG
    ).toBeLessThan(3);
  });

  it("keeps the roll nearest its neutral wrist while the forearm lies along the staff", () => {
    const animator = createAnimator();
    // The calibrated hand, at rest under its forearm, has its palm normal on
    // world +Z: square to the vertical staff.
    animator.leftHandRestLocal = new Quaternion().setFromAxisAngle(
      new Vector3(1, 0, 0),
      Math.PI / 2
    );
    const chain = shoulderAt(new Vector3(-0.3, 1.4, 0));
    animator.computeSocketTarget("left", chain, GRIP, STAFF);

    // Shoulder straight above the grip: the forearm runs down the staff and
    // every roll bends the wrist about the same.
    chain.root.position.set(0, 2.2, 0.3);
    chain.root.updateMatrixWorld(true);
    const perFrame: number[] = [];
    let last = animator.leftWristSide.palm.clone();
    for (let frame = 0; frame < 60; frame++) {
      animator.computeSocketTarget("left", chain, GRIP, STAFF);
      const now = animator.leftWristSide.palm.clone();
      perFrame.push(now.angleTo(last) * DEG);
      last = now;
    }

    expect(Math.max(...perFrame)).toBeLessThanOrEqual(6 + 1e-6);
    expect(last.angleTo(new Vector3(0, 0, 1)) * DEG).toBeLessThan(3);
  });

  it("rolls the hand onto the side the socket chose", () => {
    const animator = createAnimator();
    const shoulder = new Vector3(-0.3, 1.4, 0);
    const chain = shoulderAt(shoulder);
    const hand = {
      targetPosition: GRIP.clone(),
      wristRotation: STAFF.clone(),
      weight: 1,
    };

    for (let frame = 0; frame < 60; frame++) {
      animator.computeSocketTarget("left", chain, GRIP, STAFF);
      animator.applyWristOrientation("left", chain, hand, 1);
      chain.root.updateMatrixWorld(true);
    }

    const handQuat = chain.effector.getWorldQuaternion(new Quaternion());
    const knuckles = GRIP_AXIS.clone().applyQuaternion(handQuat);
    const palmNormal = PALM_NORMAL.clone().applyQuaternion(handQuat);
    expect(knuckles.angleTo(STAFF_PINKY) * DEG).toBeLessThan(2);
    expect(palmNormal.angleTo(animator.leftWristSide.palm) * DEG).toBeLessThan(2);
  });
});
