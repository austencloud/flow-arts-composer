/**
 * A tick for Create's pending-edit handoff (`tka-pending-edit-sequence`).
 *
 * Create reads the handoff when it mounts or when the person comes back to
 * it. Something that writes the handoff while Create is already showing (a
 * sequence carried in from an in-app browser) bumps this so Create's pending
 * edit effect looks again.
 */

let tick = $state(0);

export const pendingEditSignal = {
  get tick(): number {
    return tick;
  },
  bump(): void {
    tick += 1;
  },
};
