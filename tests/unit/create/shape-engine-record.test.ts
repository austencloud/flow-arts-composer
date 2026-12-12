import { describe, expect, it, vi } from "vitest";
import {
  createShapeEngineRecord,
  type ShapeEngineRecordDependencies,
} from "#lib/features/create/shape-engine/shape-engine-record.js";

function deps() {
  return {
    logActivity: vi.fn(async () => {}),
    logSequenceAction: vi.fn(async () => {}),
    logShareAction: vi.fn(async () => {}),
  } satisfies ShapeEngineRecordDependencies;
}

describe("the Shape Engine's count in the shared analytics", () => {
  it("sends a Levels shape as Generate's event, split by generation type", () => {
    const d = deps();
    createShapeEngineRecord("embedded", d).made({
      mode: "levels",
      level: 3,
      relationship: "TS",
      word: "ABAB",
      sequenceId: "seq-1",
      sequenceLength: 8,
    });

    expect(d.logSequenceAction).toHaveBeenCalledWith("generate", "seq-1", {
      sequenceWord: "ABAB",
      sequenceLength: 8,
      generationType: "shape_engine",
      trigger: "pick",
      surface: "embedded",
      shape_mode: "levels",
      shape_relationship: "TS",
      shape_level: 3,
    });
    expect(d.logActivity).not.toHaveBeenCalled();
  });

  it("sends a Ratios shape under the same event name, with its ratios and no sequence", () => {
    const d = deps();
    createShapeEngineRecord("standalone", d).made({
      mode: "ratios",
      leftRatio: "3:1",
      rightRatio: "2:1",
      relationship: "QO",
    });

    expect(d.logActivity).toHaveBeenCalledWith(
      "sequence_generate",
      "sequence",
      {
        generationType: "shape_engine",
        trigger: "pick",
        surface: "standalone",
        shape_mode: "ratios",
        shape_relationship: "QO",
        shape_left_ratio: "3:1",
        shape_right_ratio: "2:1",
      }
    );
    expect(d.logSequenceAction).not.toHaveBeenCalled();
  });

  it("counts the stage's Share as keeping, the way the viewer's Share does", () => {
    const d = deps();
    const record = createShapeEngineRecord("embedded", d);
    const shared = { sequenceId: "seq-1", word: "ABAB", sequenceLength: 8 };

    record.shared({ ...shared, outcome: "copied" });
    record.shared({ ...shared, outcome: "shared" });

    const common = {
      sequenceId: "seq-1",
      sequenceWord: "ABAB",
      sequenceLength: 8,
      source: "shape_engine",
      surface: "embedded",
    };
    expect(d.logShareAction).toHaveBeenNthCalledWith(1, "link_copy", {
      ...common,
      shareMethod: "clipboard",
    });
    expect(d.logShareAction).toHaveBeenNthCalledWith(2, "sequence_share", {
      ...common,
      shareMethod: "native_link_share",
    });
  });
});
