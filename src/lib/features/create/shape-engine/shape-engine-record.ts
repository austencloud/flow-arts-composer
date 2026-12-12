/**
 * The Composer's count of what visitors make in the Shape Engine, through the
 * shared analytics service like every other method's, so the same internal
 * and local-copy rules apply.
 *
 * A shape a visitor's own choice produced is a `sequence_generate`, the event
 * Generate sends, with `generation_type` "shape_engine" and `trigger` "pick":
 * one query counts every method that makes a whole sequence in one act. The
 * stage's Share counts as keeping it (`sequence_kept`, kind "share"), as the
 * viewer's own Share does. Nothing a visitor typed, and no step or path data,
 * goes with either.
 */
import {
  logActivity,
  logSequenceAction,
  logShareAction,
} from "#lib/shared/analytics/services/posthog-activity-logger.js";
import type { ShapeEngineRecord } from "@tka/shape-engine/app/services/shape-engine-made.js";

/** Which host the engine is in: Create's Shape tab or the /shape-engine page. */
export type ShapeEngineRecordSurface = "embedded" | "standalone";

export interface ShapeEngineRecordDependencies {
  logActivity: typeof logActivity;
  logSequenceAction: typeof logSequenceAction;
  logShareAction: typeof logShareAction;
}

const DEFAULT_DEPENDENCIES: ShapeEngineRecordDependencies = {
  logActivity,
  logSequenceAction,
  logShareAction,
};

export function createShapeEngineRecord(
  surface: ShapeEngineRecordSurface,
  deps: ShapeEngineRecordDependencies = DEFAULT_DEPENDENCIES
): ShapeEngineRecord {
  return {
    made(made) {
      const common = {
        generationType: "shape_engine",
        trigger: "pick",
        surface,
        shape_mode: made.mode,
        shape_relationship: made.relationship,
      };
      if (made.mode === "levels") {
        void deps.logSequenceAction("generate", made.sequenceId, {
          sequenceWord: made.word,
          sequenceLength: made.sequenceLength,
          ...common,
          shape_level: made.level,
        });
        return;
      }
      // A spin ratio has no sequence: no id, no word, no steps.
      void deps.logActivity("sequence_generate", "sequence", {
        ...common,
        shape_left_ratio: made.leftRatio,
        shape_right_ratio: made.rightRatio,
      });
    },
    shared(shared) {
      const viaSheet = shared.outcome === "shared";
      void deps.logShareAction(viaSheet ? "sequence_share" : "link_copy", {
        sequenceId: shared.sequenceId,
        sequenceWord: shared.word,
        sequenceLength: shared.sequenceLength,
        shareMethod: viaSheet ? "native_link_share" : "clipboard",
        source: "shape_engine",
        surface,
      });
    },
  };
}
