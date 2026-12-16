// The live tiles' clock: a wrong step here shows every tile out of time with
// the main animation, or frozen while it is paused, and nothing errors.
import { describe, expect, it } from "vitest";
import { mirrorPlayback, type MirroredPlayback } from "./live-prop-motion";
import { frameBox, motionBox, tileHands, type LiveMotion } from "./live-prop-tiles";

function pose(step: number): LiveMotion {
  return {
    left: { centerPathAngle: step, staffRotationAngle: 0 },
    right: { centerPathAngle: -step, staffRotationAngle: 0 },
  };
}

function fakePlayback(mirror: ReturnType<MirroredPlayback["getMirror"]>) {
  const sampled: number[] = [];
  const playback: MirroredPlayback & { mirror: typeof mirror } = {
    mirror,
    getMirror: () => playback.mirror,
    getCurrentPropStates: () => pose(99),
    samplePropStateAt: (step) => {
      sampled.push(step);
      return pose(step);
    },
  };
  return { playback, sampled };
}

describe("mirrorPlayback", () => {
  it("gives no motion with no sequence loaded, so the tiles stay still", () => {
    const { playback } = fakePlayback(null);
    const source = mirrorPlayback(playback);
    expect(source.motion()).toBeNull();
    expect(source.samples()).toBeNull();
  });

  it("copies the main player's hands while it plays", () => {
    const { playback } = fakePlayback({ playing: true, speed: 1, totalBeats: 4, step: 2 });
    expect(mirrorPlayback(playback).motion()).toEqual(pose(99));
  });

  it("keeps moving from the paused step at the player's speed, wrapping at the end", () => {
    let now = 1000;
    const { playback } = fakePlayback({ playing: false, speed: 2, totalBeats: 4, step: 3 });
    const source = mirrorPlayback(playback, () => now);
    expect(source.motion()).toEqual(pose(3));
    now += 500; // one beat at two beats a second
    expect(source.motion()).toEqual(pose(4));
    now += 1000; // two more beats: 6 wraps to 2 in a four-beat sequence
    expect(source.motion()).toEqual(pose(2));
  });

  it("follows the player again the moment it plays", () => {
    let now = 0;
    const { playback } = fakePlayback({ playing: false, speed: 1, totalBeats: 4, step: 1 });
    const source = mirrorPlayback(playback, () => now);
    source.motion();
    now += 700;
    playback.mirror = { playing: true, speed: 1, totalBeats: 4, step: 2 };
    expect(source.motion()).toEqual(pose(99));
  });

  it("samples the whole sequence once and again only when it changes", () => {
    const { playback, sampled } = fakePlayback({ playing: true, speed: 1, totalBeats: 2, step: 1 });
    const source = mirrorPlayback(playback);
    const first = source.samples();
    expect(first).toHaveLength(49); // beats 1 to 3 at 24 a beat, both ends
    expect(sampled.at(0)).toBe(1);
    expect(sampled.at(-1)).toBe(3);
    expect(source.samples()).toBe(first);
    playback.mirror = { playing: true, speed: 1, totalBeats: 4, step: 1 };
    expect(source.samples()).not.toBe(first);
  });
});

describe("tileHands", () => {
  it("gives both hands the tile's prop with Both picked or no hand choice", () => {
    expect(tileHands("Club", null)).toEqual({ left: "club", right: "club" });
    expect(tileHands("club", { hand: "both", left: "staff", right: "fan" })).toEqual({
      left: "club",
      right: "club",
    });
  });

  it("keeps the other hand's prop with Left or Right picked", () => {
    expect(tileHands("club", { hand: "left", left: "staff", right: "Fan" })).toEqual({
      left: "club",
      right: "fan",
    });
    expect(tileHands("club", { hand: "right", left: "staff", right: "fan" })).toEqual({
      left: "staff",
      right: "club",
    });
  });
});

describe("tile framing", () => {
  it("frames each prop to everywhere it goes, centred in its tile", () => {
    // Hands at the top and bottom of the path only (angles +-90 degrees).
    const samples = [
      { left: { centerPathAngle: Math.PI / 2, staffRotationAngle: 0 }, right: { centerPathAngle: -Math.PI / 2, staffRotationAngle: 0 } },
    ];
    const box = motionBox(samples, 10, 30);
    expect(box.minY).toBeCloseTo(-180);
    expect(box.maxY).toBeCloseTo(160);
    expect(box.minX).toBeCloseTo(-30);
    expect(box.maxX).toBeCloseTo(30);
    const frame = frameBox(box, 100, 100, 1);
    expect(frame.scale).toBeCloseTo(100 / 340);
    // The box's middle (y = -10) lands on the tile's middle.
    expect(-10 * frame.scale + frame.offsetY).toBeCloseTo(0);
  });

  it("falls back to the whole hand path before the sequence is sampled", () => {
    const box = motionBox([], 20, 40);
    expect(box).toEqual({ minX: -190, minY: -190, maxX: 190, maxY: 190 });
  });
});
