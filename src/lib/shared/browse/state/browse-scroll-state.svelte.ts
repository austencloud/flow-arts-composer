/**
 * Browse's nav visibility and last scroll position.
 *
 * When `isUIVisible` is false, the app's primary navigation is hidden in Browse
 * (MainInterface reads it). Scrolling does not change it: the Add sequences
 * and Scan card sheets hide the nav while they are up, and the peek
 * indicator brings it back. `lastScrollY` is the gallery's scroll position,
 * saved so a closed viewer returns to the same place.
 */

export class BrowseScrollState {
  // UI visibility state
  isUIVisible = $state(true);

  // Last scroll position tracking
  lastScrollY = $state(0);

  /**
   * Show all UI elements (TopBar, Navigation, Filters)
   */
  showUI() {
    this.isUIVisible = true;
  }

  /**
   * Hide all UI elements (TopBar, Navigation, Filters)
   */
  hideUI() {
    this.isUIVisible = false;
  }

  /**
   * Update the last scroll position
   */
  updateScrollPosition(scrollY: number) {
    this.lastScrollY = scrollY;
  }

  /**
   * Force UI to be visible (used for navigation events)
   */
  forceShowUI() {
    this.isUIVisible = true;
  }
}

/**
 * Singleton instance for global Browser scroll state
 */
export const browseScrollState = new BrowseScrollState();
