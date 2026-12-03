/**
 * The tool panel height the stacked Create layout gives way to, so the step
 * grid takes the height the tools leave unused. Two parts of Create ask for
 * it:
 *
 * - Sequence Actions while its drawer shows the root actions (see
 *   fittedToolPanelHeight). Zero means no fit: the drawer is closed, side by
 *   side, or in a drill-down that wants its usual height.
 * - The LOOP tab while a made LOOP's panel shows on a phone, so the LOOP in
 *   the grid gets the screen (see loopMadeFit).
 *
 * Each asker writes its own height; StandardWorkspaceLayout reads the smallest
 * positive one and moves the split. It never grows the panel.
 */
import { smallestToolPanelAsk } from "./sequence-actions-panel-height";

type Asker = "sequence-actions" | "loop-made";

const asks = $state<Record<Asker, number>>({
  "sequence-actions": 0,
  "loop-made": 0,
});

function ask(asker: Asker, height: number): void {
  asks[asker] = height > 0 ? Math.round(height) : 0;
}

/** What the layout reads: the smallest positive ask, or zero for none. */
export const toolPanelFit = {
  get toolPanelHeight(): number {
    return smallestToolPanelAsk(Object.values(asks));
  },
};

export const sequenceActionsFit = {
  get toolPanelHeight(): number {
    return toolPanelFit.toolPanelHeight;
  },
  set(height: number): void {
    ask("sequence-actions", height);
  },
};

export const loopMadeFit = {
  set(height: number): void {
    ask("loop-made", height);
  },
};
