import { beforeEach, describe, expect, it, vi } from "vitest";

const captureEvent = vi.fn();
vi.mock("#lib/shared/analytics/services/posthog.js", () => ({
  captureEvent: (...args: unknown[]) => captureEvent(...args),
}));

import {
  captureViewer3DSpeed,
  startViewer3DSpeedRecord,
  viewer3DSpeedProperties,
  type Viewer3DSpeedRecord,
} from "#lib/shared/analytics/viewer-3d-load-events.js";

function record(): Viewer3DSpeedRecord {
  const speed = startViewer3DSpeedRecord({
    entry: "switch",
    codeWarm: true,
    assetsWarm: false,
    workerCapable: true,
  });
  speed.noteState({
    scene: "ember",
    tier: "high",
    pixelRatio: 2,
    performerCount: 1,
    sceneReady: true,
  });
  return speed;
}

function feed(
  speed: Viewer3DSpeedRecord,
  frameMs: number,
  frames: number,
  active = true
): void {
  for (let frame = 0; frame < frames; frame += 1) {
    speed.observeFrame(frameMs / 1000, active);
  }
}

beforeEach(() => captureEvent.mockClear());

describe("viewer 3D speed record", () => {
  it("sends nothing before 5 measured seconds", () => {
    const speed = record();
    feed(speed, 16.7, 290); // about 4.8 s
    expect(viewer3DSpeedProperties(speed)).toBeNull();
  });

  it("reads a steady 60 frames a second as 60 with no slow frames", () => {
    const speed = record();
    feed(speed, 16.7, 600);
    const properties = viewer3DSpeedProperties(speed);
    expect(properties?.viewer_3d_fps_median).toBeCloseTo(59.9, 1);
    expect(properties?.viewer_3d_frame_p95_ms).toBeCloseTo(16.7, 1);
    expect(properties?.viewer_3d_slow_frame_share).toBe(0);
    expect(properties?.viewer_3d_measured_s).toBeCloseTo(10, 0);
  });

  it("counts one frame in ten over 33 ms as a slow share near 0.1", () => {
    const speed = record();
    for (let block = 0; block < 60; block += 1) {
      feed(speed, 16.7, 9);
      feed(speed, 50, 1);
    }
    expect(viewer3DSpeedProperties(speed)?.viewer_3d_slow_frame_share).toBe(
      0.1
    );
  });

  it("does not count inactive frames", () => {
    const speed = record();
    feed(speed, 50, 600, false);
    feed(speed, 16.7, 200);
    // 200 active frames are 3.3 s: under the 5 s floor.
    expect(viewer3DSpeedProperties(speed)).toBeNull();
  });

  it("starts the numbers over on a scene change and counts the change", () => {
    const speed = record();
    feed(speed, 50, 300);
    speed.noteState({
      scene: "forest",
      tier: "medium",
      pixelRatio: 1.25,
      performerCount: 2,
      sceneReady: true,
    });
    feed(speed, 16.7, 600);
    const properties = viewer3DSpeedProperties(speed);
    expect(properties?.viewer_3d_scene).toBe("forest");
    expect(properties?.viewer_3d_scene_changes).toBe(1);
    expect(properties?.viewer_3d_slow_frame_share).toBe(0);
    expect(properties?.viewer_3d_quality_start).toBe("medium");
  });

  it("keeps the tier at scene ready apart from the tier at the end", () => {
    const speed = record();
    feed(speed, 16.7, 600);
    speed.noteState({
      scene: "ember",
      tier: "medium",
      pixelRatio: 1,
      performerCount: 1,
      sceneReady: true,
    });
    const properties = viewer3DSpeedProperties(speed);
    expect(properties?.viewer_3d_quality_start).toBe("high");
    expect(properties?.viewer_3d_quality_end).toBe("medium");
    expect(properties?.viewer_3d_pixel_ratio_end).toBe(1);
  });
});

describe("one speed record per 3D viewing", () => {
  it("close then page hide sends once", () => {
    const speed = record();
    feed(speed, 16.7, 600);
    captureViewer3DSpeed(speed); // close
    captureViewer3DSpeed(speed); // page hide
    expect(captureEvent).toHaveBeenCalledTimes(1);
    expect(captureEvent).toHaveBeenCalledWith(
      "viewer_3d_speed",
      expect.any(Object),
      { send_instantly: true, transport: "sendBeacon" }
    );
  });

  it("page hide then close sends once", () => {
    const speed = record();
    feed(speed, 16.7, 600);
    captureViewer3DSpeed(speed); // page hide
    feed(speed, 16.7, 600);
    captureViewer3DSpeed(speed); // close
    expect(captureEvent).toHaveBeenCalledTimes(1);
  });

  it("refuses a second send even after more frames", () => {
    const speed = record();
    feed(speed, 16.7, 600);
    expect(viewer3DSpeedProperties(speed)).not.toBeNull(); // page hidden
    feed(speed, 16.7, 600); // visible again
    expect(viewer3DSpeedProperties(speed)).toBeNull(); // leaving 3D
  });

  it("asked under 5 s, then fed more, sends once with the combined time", () => {
    const speed = record();
    feed(speed, 16.7, 180); // about 3 s
    expect(viewer3DSpeedProperties(speed)).toBeNull(); // page hidden
    feed(speed, 16.7, 600); // visible again, about 10 s
    expect(viewer3DSpeedProperties(speed)?.viewer_3d_measured_s).toBeCloseTo(
      13, 0
    );
    expect(viewer3DSpeedProperties(speed)).toBeNull();
  });

  it("a second viewing is a new record that sends its own", () => {
    const first = record();
    feed(first, 16.7, 600);
    captureViewer3DSpeed(first);
    const second = record();
    feed(second, 16.7, 600);
    captureViewer3DSpeed(second);
    expect(captureEvent).toHaveBeenCalledTimes(2);
  });
});

describe("speed payload", () => {
  it("holds only the speed fields and the load record's context", () => {
    const speed = record();
    feed(speed, 16.7, 600);
    const properties = viewer3DSpeedProperties(speed);
    expect(Object.keys(properties ?? {}).sort()).toEqual(
      [
        "viewer_3d_assets_warm",
        "viewer_3d_code_warm",
        "viewer_3d_entry",
        "viewer_3d_fps_median",
        "viewer_3d_frame_p95_ms",
        "viewer_3d_measured_s",
        "viewer_3d_performer_count",
        "viewer_3d_pixel_ratio_end",
        "viewer_3d_quality_end",
        "viewer_3d_quality_start",
        "viewer_3d_scene",
        "viewer_3d_scene_changes",
        "viewer_3d_slow_frame_share",
        "viewer_3d_worker_capable",
      ].sort()
    );
    const text = JSON.stringify(properties).toLowerCase();
    expect(text).not.toMatch(/renderer|gpu|vendor|driver|sequence|word/);
  });
});
