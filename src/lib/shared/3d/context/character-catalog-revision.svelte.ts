/**
 * The shared character catalog is a plain array that dev-only bodies are
 * pushed into, some of them after a fetch (`local-cast-characters.ts`). A
 * picker that already read the array would never see those late arrivals, so
 * whoever adds to it bumps this count and the default catalog reads it.
 */
let revision = $state(0);

export function markCharacterCatalogChanged(): void {
  revision += 1;
}

/** Read inside a reactive scope to re-run it whenever the catalog grows. */
export function characterCatalogRevision(): number {
  return revision;
}
