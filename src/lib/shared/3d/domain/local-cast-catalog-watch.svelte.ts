/**
 * Test helper for `local-cast-characters.test.ts`: reads a catalog the way
 * the character picker does (`$derived(getCatalog())`) and records each list
 * that derived value produces, so a test can see whether a later change to
 * the catalog ever reaches the picker.
 */
export function watchCatalog<T>(read: () => readonly T[]): {
  seen: (readonly T[])[];
  stop: () => void;
} {
  const seen: (readonly T[])[] = [];
  const stop = $effect.root(() => {
    const list = $derived(read());
    $effect(() => {
      seen.push(list);
    });
  });
  return { seen, stop };
}
