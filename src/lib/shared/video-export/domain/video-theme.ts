/**
 * The look a video is drawn in.
 *
 * Videos always use the dark look. Every frame is laid over opaque black
 * (export-frame-compositor), and on 2026-10-26 Austen kept Dark as the only
 * video background after seeing Light and Clear ("Dark mode is the only thing
 * that I know looks good for sure"). So the viewer's own light theme must not
 * reach the export: in the light look the step number, letter and grid points
 * are drawn dark, and they vanish on the black frame.
 *
 * A caller that picks the look on purpose (the mandala clip bake) still passes
 * `previewDarkMode`, and that wins.
 */
export function videoExportDarkMode(previewDarkMode?: boolean | null): boolean {
  return previewDarkMode ?? true;
}
