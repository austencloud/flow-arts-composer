export type SceneControlTool =
  | "performer"
  | "formation"
  | "camera"
  | "scene"
  | "presets"
  | "dev";

/**
 * One rail entry a host contributes, for a surface the viewer itself has no
 * concept of. Deliberately not a `SceneControlTool`: the inspector's union
 * stays closed, and the host renders its own panel in the same column. The
 * Film Director's capability panel is the first, because what it edits — the
 * film document — exists in no other host.
 */
export interface SceneControlHostTool {
  id: string;
  label: string;
  icon: string;
}

export type SceneControlPresentation = "compact" | "overlay" | "docked";

export interface SceneControlLayout {
  presentation: SceneControlPresentation;
  panelWidth: number;
  reservedWidth: number;
  /**
   * Room kept along the stage's bottom edge, set only while the performer
   * edit view holds its band and tools row there. The host moves the stage's
   * bottom edge up by this much, the way it moves the right edge for
   * `reservedWidth`.
   */
  reservedBottom?: number;
}

const COMPACT_WIDTH = 768;
const COMPACT_HEIGHT = 544;
const COMPACT_LANDSCAPE_WIDTH = 1100;
const CRITICALLY_SHALLOW_HEIGHT = 500;
const PANEL_MIN_WIDTH = 520;
const PANEL_MAX_WIDTH = 1100;
const PANEL_WIDTH_FRACTION = 0.32;
const RAIL_AND_SEAM_WIDTH = 92;
/** What a short window's second rail column adds (one button and its gap). */
export const RAIL_SECOND_COLUMN_WIDTH = 56;
/** A panel in its own column gives up width before the stage drops below this. */
const COMFORTABLE_STAGE_WIDTH = 480;
/** The narrowest a panel in its own column gets. */
const DOCKED_PANEL_FLOOR_WIDTH = 360;
/** A stage narrower than this cannot show a performer, so the panel floats. */
const MIN_USABLE_STAGE_WIDTH = 300;
/** An upright phone. The camera never frames a stage as narrower than this. */
const NARROWEST_FRAMING_ASPECT = 9 / 16;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

export function sceneInspectorPanelWidth(workspaceWidth: number): number {
  if (!Number.isFinite(workspaceWidth) || workspaceWidth <= 0) {
    return PANEL_MIN_WIDTH;
  }

  return Math.round(
    clamp(
      workspaceWidth * PANEL_WIDTH_FRACTION,
      PANEL_MIN_WIDTH,
      PANEL_MAX_WIDTH
    )
  );
}

/**
 * The width of a panel that takes its own column beside the stage, or null
 * when no column fits.
 *
 * A panel drawn over the stage hides the performer it edits: on a half-width
 * desktop window the full panel covers more than half of the scene. So the
 * column narrows first, down to its floor, to leave the performer a stage to
 * stand in. Only when even that leaves no usable stage does the panel float.
 */
function dockedPanelWidth(
  workspaceWidth: number,
  railAndSeam: number
): number | null {
  const roomBesideStage =
    workspaceWidth - railAndSeam - COMFORTABLE_STAGE_WIDTH;
  const width = Math.max(
    DOCKED_PANEL_FLOOR_WIDTH,
    Math.min(sceneInspectorPanelWidth(workspaceWidth), roomBesideStage)
  );
  const stageWidth = workspaceWidth - width - railAndSeam;
  return stageWidth >= MIN_USABLE_STAGE_WIDTH ? width : null;
}

/**
 * The shape the camera frames the cast for, given the stage a panel leaves.
 *
 * Fitting a tall sliver exactly backs the camera so far out that the cast is
 * small and the venue's front edge rises into the picture. Below an upright
 * phone's shape the fit stops following the stage: the cast keeps its size and
 * gives up the empty margin at its sides instead.
 */
export function sceneStageFramingAspect(
  stageWidth: number,
  stageHeight: number
): number {
  const aspect = stageWidth / stageHeight;
  if (!Number.isFinite(aspect) || aspect <= 0) return 1;
  return Math.max(NARROWEST_FRAMING_ASPECT, aspect);
}

/** What the camera frames when a docked panel resizes the stage. */
export type SceneStageSubject = "cast" | "bodies";

/**
 * The stage frames the whole cast, prop reach included, except while the
 * docked panel or the performer edit view is choosing a character: the body
 * is then what is being judged, so it stands as large as the stage allows.
 * Both resize the stage; `dockIsOpen` is true for either.
 */
export function sceneStageSubject(
  dockIsOpen: boolean,
  activeTool: SceneControlTool | null,
  performerTab: string
): SceneStageSubject {
  return dockIsOpen && activeTool === "performer" && performerTab === "character"
    ? "bodies"
    : "cast";
}

/** Bars drawn over the stage's top and bottom edges, as shares of its height. */
export interface StageBars {
  top: number;
  bottom: number;
}

/** A bar may claim this much of the stage at most; the picture keeps the rest. */
const MAX_STAGE_BAR_SHARE = 0.3;

/**
 * How much of the stage the bars over it cover: the performer bar (and its
 * hint) from the top, the transport's reserve from the bottom. The camera
 * keeps the bodies between them.
 */
export function stageBarShares(
  stageHeight: number,
  topBarBottomPx: number,
  bottomBarPx: number
): StageBars {
  if (!Number.isFinite(stageHeight) || stageHeight <= 0) {
    return { top: 0, bottom: 0 };
  }
  const share = (px: number): number =>
    Number.isFinite(px) && px > 0
      ? Math.min(px / stageHeight, MAX_STAGE_BAR_SHARE)
      : 0;
  return { top: share(topBarBottomPx), bottom: share(bottomBarPx) };
}

// ── The performer edit view ───────────────────────────────────────────────
// Where the performer panel would cover the stage (a phone, an unfolded Fold),
// editing a performer opens a view that gives the stage its own share of the
// screen instead. Upright the choices sit in one band under the stage;
// sideways they take a column beside it. Either way the tools run along the
// bottom edge.

export type PerformerEditArrangement = "stacked" | "beside";

/** The tools row along the edit view's bottom edge: an icon over its name. */
export const EDIT_TOOLS_ROW_HEIGHT = 60;
/** The column of choices when the stage stands beside it. */
export const EDIT_COLUMN_WIDTH = 360;
/**
 * At least this much wider than tall and the space is held sideways. An
 * unfolded Fold held upright (707x676) is nearly square, and Austen holds it
 * upright: it stays stacked. Turned (823x566) it is half again as wide.
 */
const BESIDE_MIN_ASPECT = 1.2;
/** The band takes this share of the height, between the limits below. */
const EDIT_BAND_SHARE = 0.32;
const EDIT_BAND_MIN_HEIGHT = 200;
const EDIT_BAND_MAX_HEIGHT = 280;

export interface PerformerEditMetrics {
  arrangement: PerformerEditArrangement;
  /** The band of choices under the stage, stacked; 0 beside. */
  bandHeight: number;
  /** The column of choices beside the stage; 0 stacked. */
  columnWidth: number;
  toolsRowHeight: number;
  /** What the stage gives up on its right edge. */
  reservedWidth: number;
  /** What the stage gives up along its bottom edge. */
  reservedBottom: number;
}

/**
 * The arrangement and sizes of the edit view for the space it fills once it
 * is open. They depend on that size alone, never on the tool, so changing
 * tools never moves the stage. The stage gets most of any extra height: the
 * band grows a third as fast and stops at its ceiling.
 */
export function performerEditMetrics(
  width: number,
  height: number
): PerformerEditMetrics {
  const beside =
    width > 0 &&
    height > 0 &&
    width >= height * BESIDE_MIN_ASPECT &&
    width - EDIT_COLUMN_WIDTH >= MIN_USABLE_STAGE_WIDTH;
  if (beside) {
    return {
      arrangement: "beside",
      bandHeight: 0,
      columnWidth: EDIT_COLUMN_WIDTH,
      toolsRowHeight: EDIT_TOOLS_ROW_HEIGHT,
      reservedWidth: EDIT_COLUMN_WIDTH,
      reservedBottom: EDIT_TOOLS_ROW_HEIGHT,
    };
  }
  const bandHeight = Math.round(
    clamp(
      (Number.isFinite(height) ? height : 0) * EDIT_BAND_SHARE,
      EDIT_BAND_MIN_HEIGHT,
      EDIT_BAND_MAX_HEIGHT
    )
  );
  return {
    arrangement: "stacked",
    bandHeight,
    columnWidth: 0,
    toolsRowHeight: EDIT_TOOLS_ROW_HEIGHT,
    reservedWidth: 0,
    reservedBottom: bandHeight + EDIT_TOOLS_ROW_HEIGHT,
  };
}

/**
 * The edit view replaces the panel wherever that panel would be drawn over
 * the stage: the phone sheet (compact) and the floating panel (overlay). A
 * docked column already leaves the stage its own room.
 */
export function usesPerformerEditView(
  presentation: SceneControlPresentation
): boolean {
  return presentation !== "docked";
}

export interface SceneControlSize {
  width: number;
  height: number;
}

/**
 * The size the presentation is decided from.
 *
 * Opening the edit view hides the host's header and mode bar, and the
 * workspace grows into that room. Deciding from the grown size can call a
 * sideways Fold (823x566) wide enough for the docked column, which closes the
 * edit view, which brings the chrome back, which reopens it: a loop. So while
 * the edit view is open the decision reads the workspace as it would be with
 * that chrome back, `yielded` being the room the chrome gave up when it
 * opened. A turned or unfolded window still changes the live size, so the
 * decision follows the window, never the edit view.
 */
export function sceneControlDecisionSize(
  live: SceneControlSize,
  editOpen: boolean,
  yielded: SceneControlSize
): SceneControlSize {
  if (!editOpen) return live;
  return {
    width: Math.max(0, live.width - Math.max(0, yielded.width)),
    height: Math.max(0, live.height - Math.max(0, yielded.height)),
  };
}

/**
 * The space the edit view fills once it is open: the workspace now plus the
 * chrome still in the way, which steps aside as the view opens and comes back
 * when it closes. While that chrome animates out the workspace grows by what
 * it loses, so the sum holds still. The arrangement and the camera both read
 * this, so the stage and the camera each move once, straight to where they
 * end. Settled open, nothing is in the way and it is the live size.
 */
export function performerEditFrameSize(
  live: SceneControlSize,
  inTheWay: SceneControlSize
): SceneControlSize {
  return {
    width: live.width + Math.max(0, inTheWay.width),
    height: live.height + Math.max(0, inTheWay.height),
  };
}

export function resolveSceneControlLayout(
  workspaceWidth: number,
  workspaceHeight: number,
  inspectorOpen: boolean,
  inspectorUsesDock = inspectorOpen,
  railExtraWidth = 0
): SceneControlLayout {
  const railAndSeam = RAIL_AND_SEAM_WIDTH + railExtraWidth;
  const panelWidth = sceneInspectorPanelWidth(workspaceWidth);

  if (
    workspaceWidth > 0 &&
    workspaceHeight > 0 &&
    (workspaceHeight <= CRITICALLY_SHALLOW_HEIGHT ||
      workspaceWidth < COMPACT_WIDTH ||
      (workspaceWidth < COMPACT_LANDSCAPE_WIDTH &&
        workspaceHeight < COMPACT_HEIGHT))
  ) {
    return { presentation: "compact", panelWidth, reservedWidth: 0 };
  }

  const dockedWidth = dockedPanelWidth(workspaceWidth, railAndSeam);

  if (dockedWidth === null) {
    return { presentation: "overlay", panelWidth, reservedWidth: 0 };
  }

  // Short editors should float over the stage. Reserving their entire column
  // would leave a large dead rectangle below a few rows of controls.
  if (inspectorOpen && !inspectorUsesDock) {
    return { presentation: "overlay", panelWidth, reservedWidth: 0 };
  }

  return {
    presentation: "docked",
    panelWidth: dockedWidth,
    reservedWidth: inspectorOpen ? dockedWidth + railAndSeam : 0,
  };
}

/** A camera pose as the viewer reports it. */
export interface CameraPoseLike {
  position: { x: number; y: number; z: number };
  target: { x: number; y: number; z: number };
  fov?: number;
}

/**
 * Below this (scene units) a gesture left the camera where it was: a tap
 * goes through the camera controls too, and must not count as a move.
 */
export const CAMERA_MOVE_EPSILON = 0.02;

/** Whether the camera really moved between two poses: eye, aim or zoom. */
export function cameraPoseMoved(
  from: CameraPoseLike | null | undefined,
  to: CameraPoseLike | null | undefined
): boolean {
  if (!from || !to) return false;
  const gap = (
    a: { x: number; y: number; z: number },
    b: { x: number; y: number; z: number }
  ) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
  return (
    gap(from.position, to.position) > CAMERA_MOVE_EPSILON ||
    gap(from.target, to.target) > CAMERA_MOVE_EPSILON ||
    (from.fov !== undefined &&
      to.fov !== undefined &&
      Math.abs(from.fov - to.fov) > 0.5)
  );
}
