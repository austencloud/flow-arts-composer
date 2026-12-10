/**
 * The record of one wait for 3D: an event when the scene becomes visible, or
 * one when the visitor leaves before it does. Exactly one of the two per
 * wait. Further down, the record of how fast that 3D then ran. The existing `system_3d_loading` pause and play stay as they are;
 * these add how long the wait was and what had been warmed before it.
 *
 * Payloads are built here, from plain numbers and flags, so the viewer cannot
 * add sequence content to them.
 */
import { captureEvent } from "#lib/shared/analytics/services/posthog.js";
import { createRendererPerformanceWindow } from "#lib/shared/3d/components/renderer-performance-window.js";

export type Viewer3DEntry = "switch" | "direct_open";
export type Viewer3DWaitStage = "preparing" | "revealing";

export interface Viewer3DLoadRecord {
  readonly startedAt: number;
  readonly entry: Viewer3DEntry;
  readonly codeWarm: boolean;
  readonly assetsWarm: boolean;
  readonly workerCapable: boolean;
  settled: boolean;
}

export function startViewer3DLoadRecord(
  init: Omit<Viewer3DLoadRecord, "settled">
): Viewer3DLoadRecord {
  return { ...init, settled: false };
}

function baseProperties(record: Viewer3DLoadRecord, now: number) {
  return {
    viewer_3d_wait_ms: Math.max(0, Math.round(now - record.startedAt)),
    viewer_3d_entry: record.entry,
    viewer_3d_code_warm: record.codeWarm,
    viewer_3d_assets_warm: record.assetsWarm,
    // The page cannot see which renderer Viewer3DCanvas picked without
    // loading it; this is whether the worker renderer was available.
    viewer_3d_worker_capable: record.workerCapable,
  };
}

/** Properties for `viewer_3d_visible`, or null if this wait already ended. */
export function viewer3DVisibleProperties(
  record: Viewer3DLoadRecord,
  now: number
): Record<string, unknown> | null {
  if (record.settled) return null;
  record.settled = true;
  return baseProperties(record, now);
}

/** Properties for `viewer_3d_abandoned`, or null if this wait already ended. */
export function viewer3DAbandonedProperties(
  record: Viewer3DLoadRecord,
  now: number,
  stage: Viewer3DWaitStage
): Record<string, unknown> | null {
  if (record.settled) return null;
  record.settled = true;
  return { ...baseProperties(record, now), viewer_3d_stage_reached: stage };
}

export function captureViewer3DVisible(
  record: Viewer3DLoadRecord,
  now: number
): void {
  const properties = viewer3DVisibleProperties(record, now);
  if (properties) captureEvent("viewer_3d_visible", properties);
}

export function captureViewer3DAbandoned(
  record: Viewer3DLoadRecord,
  now: number,
  stage: Viewer3DWaitStage
): void {
  const properties = viewer3DAbandonedProperties(record, now, stage);
  // Leaving the page is the common way to abandon; beacon so it survives.
  if (properties)
    captureEvent("viewer_3d_abandoned", properties, {
      send_instantly: true,
      transport: "sendBeacon",
    });
}

// ── How fast one 3D viewing ran ────────────────────────────────────────────
//
// One `viewer_3d_speed` event per 3D viewing, sent when the viewer leaves 3D
// or the page is hidden, whichever comes first. The viewer feeds it the frames
// its adaptive quality governor already observes (the one per-frame seam both
// renderer paths share), so there is no second frame clock. The statistics
// come from the renderer performance window. Nothing here names the visitor,
// the sequence, or the graphics chip.

/** Below this much measured time a viewing sends nothing. */
export const VIEWER_3D_SPEED_MIN_MEASURED_MS = 5000;
// A gap this long while active is a stall or resume, not a frame; the
// quality governor discards it for the same reason.
const MAX_MEASURED_FRAME_MS = 1000;

export type Viewer3DSpeedTier = "low" | "medium" | "high";

export interface Viewer3DSpeedState {
  readonly scene: string;
  readonly tier: Viewer3DSpeedTier;
  readonly pixelRatio: number;
  readonly performerCount: number;
  readonly sceneReady: boolean;
}

export interface Viewer3DSpeedRecord {
  observeFrame(deltaSeconds: number, active: boolean): void;
  noteState(state: Viewer3DSpeedState): void;
  /** Properties to send, or null if under 5 measured seconds or already sent. */
  takeProperties(): Record<string, unknown> | null;
}

export function startViewer3DSpeedRecord(
  context: Pick<
    Viewer3DLoadRecord,
    "entry" | "codeWarm" | "assetsWarm" | "workerCapable"
  >
): Viewer3DSpeedRecord {
  const frames = createRendererPerformanceWindow();
  let measuredMs = 0;
  let sent = false;
  let scene: string | null = null;
  let sceneChanges = 0;
  let qualityStart: Viewer3DSpeedTier | null = null;
  let last: Viewer3DSpeedState | null = null;

  return {
    observeFrame(deltaSeconds, active) {
      if (sent || !active) return;
      const frameMs = deltaSeconds * 1000;
      if (!Number.isFinite(frameMs) || frameMs <= 0) return;
      if (frameMs > MAX_MEASURED_FRAME_MS) return;
      frames.record(frameMs);
      measuredMs += frameMs;
    },
    noteState(state) {
      if (sent) return;
      if (scene !== null && state.scene !== scene) {
        // The numbers describe the last scene only.
        sceneChanges += 1;
        frames.reset();
        measuredMs = 0;
        qualityStart = null;
      }
      scene = state.scene;
      if (qualityStart === null && state.sceneReady) qualityStart = state.tier;
      last = state;
    },
    takeProperties() {
      if (sent || !last || measuredMs < VIEWER_3D_SPEED_MIN_MEASURED_MS)
        return null;
      sent = true;
      const stats = frames.snapshot();
      return {
        viewer_3d_entry: context.entry,
        viewer_3d_code_warm: context.codeWarm,
        viewer_3d_assets_warm: context.assetsWarm,
        viewer_3d_worker_capable: context.workerCapable,
        viewer_3d_scene: last.scene,
        viewer_3d_fps_median:
          stats.frameP50Ms > 0 ? round(1000 / stats.frameP50Ms, 1) : 0,
        viewer_3d_frame_p95_ms: round(stats.frameP95Ms, 1),
        viewer_3d_slow_frame_share: round(stats.longFrameRate, 2),
        viewer_3d_quality_start: qualityStart ?? last.tier,
        viewer_3d_quality_end: last.tier,
        viewer_3d_pixel_ratio_end: round(last.pixelRatio, 2),
        viewer_3d_measured_s: round(measuredMs / 1000, 1),
        viewer_3d_performer_count: last.performerCount,
        viewer_3d_scene_changes: sceneChanges,
      };
    },
  };
}

function round(value: number, digits: number): number {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
}

/** Properties for `viewer_3d_speed`; null when there is nothing to send. */
export function viewer3DSpeedProperties(
  record: Viewer3DSpeedRecord
): Record<string, unknown> | null {
  return record.takeProperties();
}

export function captureViewer3DSpeed(record: Viewer3DSpeedRecord): void {
  const properties = viewer3DSpeedProperties(record);
  // Sent on leaving 3D or on page hide; beacon so the page hide survives.
  if (properties)
    captureEvent("viewer_3d_speed", properties, {
      send_instantly: true,
      transport: "sendBeacon",
    });
}

export function workerRendererAvailable(): boolean {
  return (
    typeof Worker !== "undefined" &&
    typeof HTMLCanvasElement !== "undefined" &&
    "transferControlToOffscreen" in HTMLCanvasElement.prototype
  );
}
