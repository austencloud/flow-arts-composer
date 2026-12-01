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

/**
 * Reports the look scale of the post frame (`[data-post-canvas]`) the node sits
 * in, once on mount and again whenever the frame's size changes.
 *
 * The frame is measured by its layout box, which a transform cannot touch.
 * The layer's own box is no use: a tunnel or a lift moves and scales it, and
 * the light must not change as it moves. While the frame is cropping its box
 * is the crop stage, not the post, so the last value stands until it ends.
 */
export function postFrameLookScale(
  node: HTMLElement,
  report: (scale: number) => void
) {
  const frame = node.closest<HTMLElement>("[data-post-canvas]");
  if (!frame) return {};
  let current = report;

  const measure = () => {
    if (frame.classList.contains("cropping")) return;
    const scale = postLookScale(frame.clientWidth, frame.clientHeight);
    if (scale !== undefined) current(scale);
  };
  measure();

  const resize = new ResizeObserver(measure);
  resize.observe(frame);
  // Leaving the crop changes the class before the box settles; read again then.
  const classes = new MutationObserver(measure);
  classes.observe(frame, { attributes: true, attributeFilter: ["class"] });

  return {
    update(next: (scale: number) => void) {
      current = next;
    },
    destroy() {
      resize.disconnect();
      classes.disconnect();
    },
  };
}
