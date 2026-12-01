/**
 * Finds where the marked steps stand in the list under their page, so a tile
 * can travel from its own place there and back to it.
 */

import type { TileBox } from "./marked-page-layout";

/**
 * A step counts as at home only where its tile can be seen: one on another
 * type's page, or scrolled out of sight, would fly in from nowhere.
 */
function inSight(tile: HTMLElement, list: HTMLElement): boolean {
  const rect = tile.getBoundingClientRect();
  if (rect.width === 0) return false;
  const x = rect.left + rect.width / 2;
  const y = rect.top + rect.height / 2;
  for (
    let box: HTMLElement | null = tile.parentElement;
    box;
    box = box === list ? null : box.parentElement
  ) {
    const { overflowX, overflowY } = getComputedStyle(box);
    const clips = overflowX !== "visible" || overflowY !== "visible";
    if (!clips && box !== list) continue;
    const edge = box.getBoundingClientRect();
    if (x < edge.left || x > edge.right || y < edge.top || y > edge.bottom) {
      return false;
    }
  }
  return true;
}

/** Each step's tile box, measured from the list's top left corner. */
export function findTileHomes(
  list: HTMLElement | null,
  steps: readonly { id: string }[]
): Map<string, TileBox> {
  const homes = new Map<string, TileBox>();
  if (!list) return homes;
  const wanted = new Set(steps.map((step) => step.id));
  const corner = list.getBoundingClientRect();
  for (const tile of list.querySelectorAll<HTMLElement>("[data-option-key]")) {
    const id = tile.dataset["optionKey"];
    if (!id || !wanted.has(id) || !inSight(tile, list)) continue;
    const rect = tile.getBoundingClientRect();
    homes.set(id, {
      left: rect.left - corner.left,
      top: rect.top - corner.top,
      size: rect.width,
    });
  }
  return homes;
}
