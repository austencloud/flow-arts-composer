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
 * - Generate while its settings are folded to one row under a sequence on a
 *   narrow phone, so the sequence gets the room the cards held (see
 *   generateFoldFit).
 *
 * Each asker writes its own height; StandardWorkspaceLayout reads the smallest
 * positive one and moves the split. It never grows the panel.
 */
import { smallestToolPanelAsk } from "./sequence-actions-panel-height";

type Asker = "sequence-actions" | "loop-made" | "generate-folded";

const asks = $state<Record<Asker, number>>({
  "sequence-actions": 0,
  "loop-made": 0,
  "generate-folded": 0,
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

export const generateFoldFit = {
  /** True while the folded row asks for its height. The step grid then fits
   *  every step into the band the cards gave back (StepGrid). */
  get active(): boolean {
    return asks["generate-folded"] > 0;
  },
  set(height: number): void {
    ask("generate-folded", height);
  },
};
