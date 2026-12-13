/**
 * Multiply turns a finished Assemble sequence into a tunnel: copies of it
 * turned around the centre, drawn by the viewer's own tunnel. The 2 / 4 / 8
 * switch picks one of the viewer's built-in formations, because the grid has
 * eight points and its tunnels come in those counts: Duo, Radial, Pinwheel.
 * It saves nothing; Save still saves the one sequence.
 */
export const MULTIPLY_COUNTS = [2, 4, 8] as const;
export type MultiplyCount = (typeof MULTIPLY_COUNTS)[number];

/** Four performers to start, the count the approved card showed. */
export const DEFAULT_MULTIPLY_COUNT: MultiplyCount = 4;

const PRESET_FOR_COUNT: Record<MultiplyCount, string> = {
  2: "duo",
  4: "radial",
  8: "pinwheel",
};

/** The viewer's built-in tunnel preset for this many performers. */
export function multiplyPresetId(count: MultiplyCount): string {
  return PRESET_FOR_COUNT[count];
}
