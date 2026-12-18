import type { PostProject } from "@austencloud/video-editor/core";
import type { PostAnimationItem } from "./item-kinds";

/**
 * The post frame's short side, in CSS pixels at pixel ratio 1, that the LED
 * look was judged at. It is the default render window Austen picked the look in.
 */
export const POST_LOOK_SHORT_SIDE_PX = 488;

/** CSS pixels of a frame of this size per pixel of the look it was judged at. */
export function postLookScale(
  width: number,
  height: number
): number | undefined {
  const short = Math.min(width, height);
  return short > 0 ? short / POST_LOOK_SHORT_SIDE_PX : undefined;
}

/** A width and a height: a frame or a canvas in CSS pixels, or a box as shares of the frame. */
export interface LookSize {
  width: number;
  height: number;
}

/**
 * How large a canvas is drawn against the post's largest animation, 0 to 1.
 *
 * The look is judged on the post frame, so every canvas once glowed at the
 * same size, and a pictograph split down to a small cell kept the full glow
 * and blew out. The light now shrinks with the canvas, as its grid does. The
 * largest box any animation clip rests in is full size and keeps the look, and
 * so does anything drawn larger, like a tunnel opening full-frame: no canvas
 * glows bigger than it did.
 *
 * Both sides are layout boxes, which transforms cannot touch, and a transform
 * scales the light with the grid anyway.
 */
export function canvasLookShare(
  canvas: LookSize,
  frame: LookSize,
  boxes: readonly LookSize[]
): number {
  const drawn = Math.min(canvas.width, canvas.height);
  let full = 0;
  for (const box of boxes) {
    full = Math.max(
      full,
      Math.min(box.width * frame.width, box.height * frame.height)
    );
  }
  // Layout sizes come in whole pixels: within one of full size is full size.
  if (!(drawn > 0) || !(full > 0) || drawn >= full - 1) return 1;
  return drawn / full;
}

/**
 * The boxes the post's 2D animation clips rest in. A 3D stage draws no LED
 * light of this kind, so it does not set the full size.
 */
export function postAnimationBoxes(project: PostProject): LookSize[] {
  const boxes: LookSize[] = [];
  for (const track of project.tracks) {
    for (const item of track.items) {
      if (item.kind !== "animation") continue;
      const clip = item as PostAnimationItem;
      if (clip.stage3d || !clip.box) continue;
      boxes.push({ width: clip.box.width, height: clip.box.height });
    }
  }
  return boxes;
}

/**
 * Reports the look scale of the post frame (`[data-post-canvas]`) the node sits
 * in, with the frame's size, once on mount and again whenever it changes.
 *
 * The frame is measured by its layout box, which a transform cannot touch:
 * the look is judged against the whole post. How much smaller a clip's own
 * box draws it is `canvasLookShare`'s part. While the frame is cropping its box
 * is the crop stage, not the post, so the last value stands until it ends.
 */
export function postFrameLookScale(
  node: HTMLElement,
  report: (scale: number, frame: LookSize) => void
) {
  const frame = node.closest<HTMLElement>("[data-post-canvas]");
  if (!frame) return {};
  let current = report;

  const measure = () => {
    if (frame.classList.contains("cropping")) return;
    const width = frame.clientWidth;
    const height = frame.clientHeight;
    const scale = postLookScale(width, height);
    if (scale !== undefined) current(scale, { width, height });
  };
  measure();

  const resize = new ResizeObserver(measure);
  resize.observe(frame);
  // Leaving the crop changes the class before the box settles; read again then.
  const classes = new MutationObserver(measure);
  classes.observe(frame, { attributes: true, attributeFilter: ["class"] });

  return {
    update(next: (scale: number, frame: LookSize) => void) {
      current = next;
    },
    destroy() {
      resize.disconnect();
      classes.disconnect();
    },
  };
}
