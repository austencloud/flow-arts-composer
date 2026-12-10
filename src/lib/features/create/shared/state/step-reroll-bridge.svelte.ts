/**
 * Step Reroll Bridge
 *
 * Reroll belongs to Generate (it needs the options that made the sequence),
 * but the step editor that offers it belongs to Create. Generate's panel
 * attaches itself here while it is mounted; the step editor shows Reroll only
 * when the attached panel says the sequence on screen is one it made.
 */
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";

export interface StepRerollHost {
  canReroll(sequence: SequenceData | null | undefined): boolean;
  reroll(stepNumber: number): Promise<unknown>;
  readonly busy: boolean;
}

let host = $state.raw<StepRerollHost | null>(null);

export const stepRerollBridge = {
  get host(): StepRerollHost | null {
    return host;
  },
  /** Attach a host; the returned function detaches it (if still attached). */
  attach(next: StepRerollHost): () => void {
    host = next;
    return () => {
      if (host === next) host = null;
    };
  },
};
