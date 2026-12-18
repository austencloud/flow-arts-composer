import { describe, expect, it } from "vitest";
import type { PostProject } from "@austencloud/video-editor/core";
import { canvasLookShare, postAnimationBoxes } from "./post-frame-look-scale";

// Austen's Σ-VNY- reel (2026-12-17), a 1080 x 1920 post. The tunnel rests in
// the bottom of the frame, each performer splits off into a third of a row and
// each hand into a sixth. The hands' LED heads glowed almost as big as the
// performers' though their grids were half the size, so they blew out.
const FRAME = { width: 1080, height: 1920 };
const TUNNEL = { width: 1, height: 0.458333 };
const PERFORMER = { width: 0.798611, height: 0.449219 };
const HAND = { width: 0.482253, height: 0.271267 };
const BOXES = [TUNNEL, PERFORMER, HAND];
const px = (box: { width: number; height: number }) => ({
  width: box.width * FRAME.width,
  height: box.height * FRAME.height,
});

describe("canvasLookShare", () => {
  it("keeps the look on the post's largest animation, and on one drawn larger still", () => {
    expect(canvasLookShare(px(TUNNEL), FRAME, BOXES)).toBe(1);
    // The tunnel opens full-frame before it settles at the bottom.
    expect(canvasLookShare(FRAME, FRAME, BOXES)).toBe(1);
    // The editor measures it in whole pixels: 397 against 397.8 is full.
    const editorFrame = { width: 488, height: 868 };
    expect(
      canvasLookShare({ width: 488, height: 397 }, editorFrame, BOXES)
    ).toBe(1);
  });

  it("gives a cell half the glow when its grid is drawn at half the size", () => {
    // Where each one rests once the split has shrunk it into its row.
    const performer = canvasLookShare(
      px({ width: 0.452112, height: 0.254313 }),
      FRAME,
      BOXES
    );
    const hand = canvasLookShare(
      px({ width: 0.231481, height: 0.130208 }),
      FRAME,
      BOXES
    );
    expect(performer).toBeCloseTo(488 / 880, 3);
    expect(hand).toBeCloseTo(250 / 880, 3);
    expect(hand / performer).toBeCloseTo(250 / 488, 3);
  });

  it("shrinks smoothly as a split shrinks the canvas, with no jump", () => {
    let previous = canvasLookShare(px(HAND), FRAME, BOXES);
    for (let i = 1; i <= 100; i += 1) {
      const t = i / 100;
      const box = {
        width: HAND.width + (0.231481 - HAND.width) * t,
        height: HAND.height + (0.130208 - HAND.height) * t,
      };
      const share = canvasLookShare(px(box), FRAME, BOXES);
      expect(share).toBeLessThanOrEqual(previous);
      expect(previous - share).toBeLessThan(0.01);
      previous = share;
    }
  });

  it("leaves the light alone before anything is measured", () => {
    expect(canvasLookShare({ width: 0, height: 0 }, FRAME, BOXES)).toBe(1);
    expect(canvasLookShare(px(HAND), FRAME, [])).toBe(1);
  });
});

describe("postAnimationBoxes", () => {
  it("takes every 2D animation clip's resting box, not a 3D stage's or a video's", () => {
    const project = {
      tracks: [
        {
          id: "a",
          items: [
            {
              id: "v",
              kind: "video",
              box: { x: 0, y: 0, width: 1, height: 1 },
            },
            { id: "t", kind: "animation", box: { x: 0, y: 0.5, ...TUNNEL } },
          ],
        },
        {
          id: "b",
          items: [
            {
              id: "s",
              kind: "animation",
              box: { x: 0, y: 0, width: 1, height: 1 },
              stage3d: { shot: "orbit" },
            },
            { id: "h", kind: "animation", box: { x: 0, y: 0.5, ...HAND } },
          ],
        },
      ],
    } as unknown as PostProject;
    expect(postAnimationBoxes(project)).toEqual([TUNNEL, HAND]);
  });
});
