/**
 * The natural width of a path row's actions (Regenerate with its gear, Edit
 * path and More) in the language on screen. A row that is only a "Follows
 * Left" note has no actions to measure, so the leading row publishes the width
 * here and both rows size their action column, and so their steps, the same.
 *
 * `flow` is the width of the same controls in one line, which the layout reads
 * to tell whether a row's actions take one line or two.
 */
export const fuseRowActions = $state({ width: 0, flow: 0 });
