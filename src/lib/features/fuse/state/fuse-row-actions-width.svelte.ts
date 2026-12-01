/**
 * The natural width of a path row's actions (Regenerate with its gear, Edit
 * path and More) in the language on screen. A row that is only a "Follows
 * Left" note has no actions to measure, so the leading row publishes the width
 * here and both rows size their action column, and so their steps, the same.
 */
export const fuseRowActions = $state({ width: 0 });
