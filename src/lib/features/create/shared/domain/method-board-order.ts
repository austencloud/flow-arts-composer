/**
 * The order of the cards on Create's first screen. The top card, the wide one
 * on a phone, is the method this visitor used last, or Assemble when there is
 * none (Austen, 2026-12-10). The others keep one fixed order under it.
 */
const FIXED_ORDER: readonly string[] = [
  "construct",
  "generate",
  "shape-engine",
  "fuse",
  "tunnel",
  "assemble",
  "loop",
];

/** The top card for a visitor who has not used a method yet. */
export const FIRST_VISIT_TOP_METHOD = "assemble";

function rank(id: string): number {
  const index = FIXED_ORDER.indexOf(id);
  return index === -1 ? FIXED_ORDER.length : index;
}

/** The methods in board order, top card first. */
export function orderMethodBoard<T extends { id: string }>(
  methods: readonly T[],
  lastUsed: string | null
): T[] {
  const fixed = [...methods].sort((a, b) => rank(a.id) - rank(b.id));
  const top =
    fixed.find((method) => method.id === lastUsed) ??
    fixed.find((method) => method.id === FIRST_VISIT_TOP_METHOD);
  return top ? [top, ...fixed.filter((method) => method !== top)] : fixed;
}
