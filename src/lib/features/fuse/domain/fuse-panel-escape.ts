// Escape closes one thing at a time in Fuse. The settings column and the
// customize dock listen on the window, so this decides whether a given Escape
// is theirs: not when a menu, list or popup has it, not when a dialog or the
// Edit path screen sits over them, and not when it came from outside Fuse.

const POPUP =
  '[role="menu"], [role="listbox"], [aria-haspopup][aria-expanded="true"]';

// A menu closes itself on Escape before the key reaches the window, so by
// then it looks closed. The capture listener notes the popup on the way down.
const popupEscapes = new WeakSet<Event>();

export function noteFusePopupEscape(event: KeyboardEvent): void {
  if (
    event.key === "Escape" &&
    event.target instanceof Element &&
    event.target.closest(POPUP)
  ) {
    popupEscapes.add(event);
  }
}

function isShown(el: Element): boolean {
  return (
    getComputedStyle(el).visibility !== "hidden" &&
    el.getClientRects().length > 0
  );
}

export function isFusePanelEscape(
  event: KeyboardEvent,
  panel: HTMLElement | null
): boolean {
  if (
    event.key !== "Escape" ||
    event.defaultPrevented ||
    popupEscapes.has(event)
  )
    return false;
  const workspace = panel?.closest<HTMLElement>(".fuse-workspace");
  if (!workspace || workspace.closest("[inert]")) return false;
  // The Sequence Viewer keeps a hidden modal dialog on the page at all times,
  // so only a dialog that is actually showing counts.
  const overlays = document.querySelectorAll(
    '[aria-modal="true"], dialog[open], .edit-screen'
  );
  if ([...overlays].some(isShown)) return false;
  const target = event.target;
  if (target === document.body) return true;
  if (!(target instanceof Element) || !workspace.contains(target)) return false;
  return !target.closest(POPUP);
}
