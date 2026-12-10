/**
 * Create tabs whose workspace offers the Sequence Actions panel. The panel
 * shows only on these tabs, and the tool panel it slides over goes inert only
 * while it shows.
 */
export const SEQUENCE_ACTIONS_TABS: ReadonlySet<string> = new Set([
  "construct",
  "loop",
  "assemble",
  "generate",
  "spell",
]);

export function isSequenceActionsPanelShown(
  isOpen: boolean,
  activeTab: string
): boolean {
  return isOpen && SEQUENCE_ACTIONS_TABS.has(activeTab);
}
