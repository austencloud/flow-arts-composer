import {
  createEmptyPostProject,
  type PostAnimationItem,
} from "#lib/shared/post-studio-plugin/index.js";
import type { PostProject } from "@austencloud/video-editor/core";

/**
 * In-memory split hands: one full-frame animation clip whose canvas parts
 * into a left-hand and a right-hand canvas at 2 s and rejoins at 6 s, in the
 * echo style. Nothing is saved, so inspecting it cannot touch a real post.
 */
export function splitFixture(sequenceId: string): PostProject {
  const animation: PostAnimationItem = {
    id: "split-animation",
    label: "Split hands",
    kind: "animation",
    start: 0,
    duration: 8,
    box: { x: 0, y: 0, width: 1, height: 1 },
    opacity: 1,
    fadeIn: 0,
    fadeOut: 0,
    anchor: null,
    fill: false,
    overlay: true,
    split: { openAt: 2, openSeconds: 0.7, closeAt: 6, style: "echo" },
  };
  return postOf(sequenceId, animation);
}

/** How long the cast split clip runs, in seconds of the post. */
const CAST_SPLIT_SECONDS = 18;

/**
 * A two-person tunnel under a Reel's video that comes apart into its people
 * at 2 s, then the front's hands at 5 s and the back's at 8 s, and rejoins at
 * 14 s. `people` is how many there are, 2 unless the page asks for more.
 */
export function castSplitFixture(sequenceId: string, people = 2): PostProject {
  const followers = Array.from({ length: people - 1 }, (_, index) =>
    index === 0
      ? { beatsBehind: 0, mirror: true, flip: true, swap: true }
      : { beatsBehind: 2 * index }
  );
  return postOf(sequenceId, {
    id: "cast-split-animation",
    label: "Split people",
    kind: "animation",
    start: 0,
    duration: CAST_SPLIT_SECONDS,
    box: { x: 0, y: 0.573, width: 1, height: 0.427 },
    opacity: 1,
    fadeIn: 0,
    fadeOut: 0,
    anchor: null,
    fill: false,
    overlay: true,
    followers,
    panelLift: { canvasY: 0.312, canvasScale: 0.9 },
    split: {
      openAt: 2,
      openSeconds: 0.9,
      closeAt: 14,
      closeSeconds: 0.7,
      by: "performer",
      three: true,
      hands: Array.from({ length: people }, (_, performer) => ({
        performer,
        openAt: 5 + 3 * Math.min(1, performer),
        openSeconds: 0.9,
      })),
    },
  });
}

function postOf(sequenceId: string, animation: PostAnimationItem): PostProject {
  return {
    ...createEmptyPostProject({ sequenceId, now: Date.now() }),
    tracks: [
      {
        id: "main",
        hidden: false,
        locked: false,
        items: [animation],
      },
    ],
  };
}
