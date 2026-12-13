import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const logger = vi.hoisted(() => ({
  logActivity: vi.fn(async () => {}),
  logSequenceAction: vi.fn(async () => {}),
}));
vi.mock(
  "#lib/shared/analytics/services/posthog-activity-logger.js",
  () => logger
);

import {
  createFuseStepRecorder,
  fuseAnalyticsSink,
  type FuseRecordedResult,
  type FuseRecordReading,
} from "#lib/features/fuse/services/fuse-step-recording.js";

const RESULT: FuseRecordedResult = {
  sequenceId: "fused-1",
  word: "AB",
  length: 8,
  leftSource: "library",
  rightSource: "linked",
  leftLength: 8,
  rightLength: 4,
  transform: "TO",
};

describe("Fuse step recorder", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function recorderWith(
    readResult: () => FuseRecordReading<FuseRecordedResult> = () => RESULT
  ) {
    const sink = { sourceSet: vi.fn(), result: vi.fn() };
    const recorder = createFuseStepRecorder({
      sink,
      readSource: () => "generated",
      readResult,
    });
    return { sink, recorder };
  }

  it("records a burst of picks once, after the last one has stood a second", () => {
    const { sink, recorder } = recorderWith();

    for (let tap = 0; tap < 5; tap += 1) {
      recorder.sourceSet("left");
      recorder.result();
      vi.advanceTimersByTime(400);
    }
    expect(sink.sourceSet).not.toHaveBeenCalled();
    expect(sink.result).not.toHaveBeenCalled();

    vi.advanceTimersByTime(600);
    expect(sink.sourceSet).toHaveBeenCalledTimes(1);
    expect(sink.sourceSet).toHaveBeenCalledWith("left", "generated");
    expect(sink.result).toHaveBeenCalledTimes(1);
    expect(sink.result).toHaveBeenCalledWith(RESULT);
  });

  it("keeps each hand's pick apart", () => {
    const { sink, recorder } = recorderWith();

    recorder.sourceSet("left");
    recorder.sourceSet("right");
    vi.advanceTimersByTime(1000);

    expect(sink.sourceSet.mock.calls).toEqual([
      ["left", "generated"],
      ["right", "generated"],
    ]);
  });

  it("waits out a result still being built and drops one that failed", () => {
    const readings: FuseRecordReading<FuseRecordedResult>[] = [
      "busy",
      "busy",
      RESULT,
    ];
    const busyThenReady = recorderWith(() => readings.shift() ?? null);

    busyThenReady.recorder.result();
    vi.advanceTimersByTime(2000);
    expect(busyThenReady.sink.result).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1000);
    expect(busyThenReady.sink.result).toHaveBeenCalledTimes(1);

    const failed = recorderWith(() => null);
    failed.recorder.result();
    vi.advanceTimersByTime(5000);
    expect(failed.sink.result).not.toHaveBeenCalled();
  });

  it("records nothing once Fuse closes before the pick settles", () => {
    const { sink, recorder } = recorderWith();

    recorder.sourceSet("right");
    recorder.result();
    recorder.dispose();
    vi.advanceTimersByTime(5000);

    expect(sink.sourceSet).not.toHaveBeenCalled();
    expect(sink.result).not.toHaveBeenCalled();
  });
});

describe("Fuse's live recording", () => {
  beforeEach(() => {
    logger.logActivity.mockClear();
    logger.logSequenceAction.mockClear();
  });

  it("sends a made result as Generate's event, marked as Fuse", () => {
    fuseAnalyticsSink.result(RESULT);

    expect(logger.logSequenceAction).toHaveBeenCalledTimes(1);
    expect(logger.logSequenceAction).toHaveBeenCalledWith(
      "generate",
      "fused-1",
      {
        sequenceWord: "AB",
        sequenceLength: 8,
        generationType: "fuse",
        trigger: "pick",
        fuse_left_source: "library",
        fuse_right_source: "linked",
        fuse_left_length: 8,
        fuse_right_length: 4,
        fuse_transform: "TO",
      }
    );
  });

  it("leaves out the word while a step has no letter, and the rule in Separate", () => {
    fuseAnalyticsSink.result({ ...RESULT, word: null, transform: null });

    const sent = logger.logSequenceAction.mock.calls[0]![2] as Record<
      string,
      unknown
    >;
    expect(sent).not.toHaveProperty("sequenceWord");
    expect(sent).not.toHaveProperty("fuse_transform");
  });

  it("sends a hand's pick as its side and kind only", () => {
    fuseAnalyticsSink.sourceSet("left", "library");

    expect(logger.logActivity).toHaveBeenCalledTimes(1);
    expect(logger.logActivity).toHaveBeenCalledWith(
      "fuse_source_set",
      "sequence",
      { side: "left", source: "library" }
    );
  });
});
