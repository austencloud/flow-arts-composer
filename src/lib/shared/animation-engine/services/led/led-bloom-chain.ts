/** Levels the glare pyramid composites, counted from the first one the display reads. */
export const BLOOM_COMPOSITED_LEVELS = 5;

export interface BloomLevel {
  w: number;
  h: number;
}

export interface BloomChain {
  /** Prefilter levels first, then the composited ones. */
  levels: BloomLevel[];
  /** How many leading levels are prefilter. Karis, upsample and composite start after them. */
  prefilterCount: number;
}

/**
 * Sizes of the glare pyramid for a canvas drawn `k` times larger than the look
 * it was judged at (canvas pixels per look pixel).
 *
 * The five composited levels start where the look's own pyramid would, at the
 * canvas over k, so the glare spans the same share of the picture at any size.
 * Starting there straight from a big canvas would skip pixels and leave gaps in
 * the glow, so plain halvings of the canvas come first while the next half is
 * still clearly bigger than that start. At k of 1 or less there is nothing to
 * skip and the chain is exactly the one the app has always built.
 */
export function bloomChainSizes(
  width: number,
  height: number,
  k?: number
): BloomChain {
  // A ratio a hair over 1 (1.0000000298) is 1: it must not add a prefilter level.
  const raw = Math.max(1, k && Number.isFinite(k) ? k : 1);
  const scale = raw < 1.001 ? 1 : raw;
  const levels: BloomLevel[] = [];

  let w = Math.max(1, Math.floor(width / scale / 2 + 1e-3));
  let h = Math.max(1, Math.floor(height / scale / 2 + 1e-3));

  let prefilterCount = 0;
  if (scale > 1) {
    let pw = width;
    let ph = height;
    while (pw / 2 > w * 1.01) {
      pw = Math.max(1, Math.floor(pw / 2));
      ph = Math.max(1, Math.floor(ph / 2));
      levels.push({ w: pw, h: ph });
      prefilterCount++;
    }
  }

  for (let i = 0; i < BLOOM_COMPOSITED_LEVELS; i++) {
    if (i > 0) {
      w = Math.max(1, Math.floor(w / 2));
      h = Math.max(1, Math.floor(h / 2));
    }
    levels.push({ w, h });
  }
  return { levels, prefilterCount };
}
