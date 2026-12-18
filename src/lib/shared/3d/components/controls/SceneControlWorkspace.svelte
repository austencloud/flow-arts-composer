<script lang="ts">
  import MobileSceneControls from "../MobileSceneControls.svelte";
  import BottomSheet from "./BottomSheet.svelte";
  import { getViewer3DContext } from "../../context/viewer-3d-context";
  import {
    RAIL_SECOND_COLUMN_WIDTH,
    performerEditFrameSize,
    performerEditMetrics,
    resolveSceneControlLayout,
    sceneControlDecisionSize,
    usesPerformerEditView,
    cameraPoseMoved,
    sceneStageFramingAspect,
    sceneStageSubject,
    stageBarShares,
    type SceneControlHostTool,
    type SceneControlLayout,
    type SceneControlSize,
    type SceneControlTool,
    type SceneStageSubject,
    type StageBars,
  } from "../../domain/scene-control-layout";
  import type {
    ViewerActionSink,
    ViewerControlSink,
  } from "#lib/shared/sequence-viewer/domain/viewer-control-analytics.js";
  import { dockSlide } from "#lib/shared/transitions/dock-slide.js";
  import { createSheetDismiss } from "./sheet-dismiss";
  import { shouldDeferEscapeShortcut } from "#lib/shared/keyboard/domain/escape-shortcut-target.js";
  import SaveSceneModal from "#lib/features/scene-3d-collection/components/SaveSceneModal.svelte";
  import PerformerSpine from "./PerformerSpine.svelte";
  import SelectionToolbar from "#lib/shared/components/selection/SelectionToolbar.svelte";
  import SceneControlInspector from "./SceneControlInspector.svelte";
  import SceneControlRail from "./SceneControlRail.svelte";
  import PerformerEditView from "./PerformerEditView.svelte";
  import type {
    PerformerEditSink,
    PerformerHubTab,
  } from "./performer-hub-types";
  import { onMount, untrack, type Snippet } from "svelte";
  import { flyFade, growFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import {
    DIRECT_PERFORMER_SELECTION_EVENT,
    type DirectPerformerSelectionDetail,
  } from "../performer-interaction/performer-pointer-interaction.svelte";

  interface Props {
    bpm?: number;
    unrealDisabledReason?: string | null;
    onSettingChange?: ViewerControlSink;
    onAction?: ViewerActionSink;
    onLayoutChange?: (layout: SceneControlLayout) => void;
    showCompactPlayback?: boolean;
    isPlaying?: boolean;
    onPlaybackToggle?: () => void;
    onStepForward?: () => void;
    onStepBackward?: () => void;
    /** Leaves room for host-owned close/fullscreen controls above the rail. */
    topOffset?: string;
    /**
     * The same reservation, but for the top-LEFT corner alone, where the
     * performer bar pins itself. A host whose top band is occupied only on the
     * right — commands there, nothing over the corner — publishes a smaller
     * number here and lets the bar sit up in the corner while the inspector
     * still clears the chrome opposite it. Unset, the bar follows topOffset.
     */
    topLeftOffset?: string;
    /**
     * Leaves room for host-owned chrome below the rail, such as a transport.
     * Left unset, each surface keeps its own default sized for the sequence
     * viewer's bar.
     */
    bottomOffset?: string;
    /**
     * Leaves room for host-owned chrome in the stage's top-left corner, where
     * the performer bar sits. The Film Director's back-to-Films button lands
     * there; without this the bar renders underneath it.
     */
    leftOffset?: string;
    /**
     * Whether this host offers saving the live viewer state as a reusable look.
     * The Director turns it off: its artifact is the film document, and a
     * viewer snapshot taken there records one instant of a playing film with no
     * relationship to what is being authored.
     */
    allowSaveScene?: boolean;
    /** Forwarded to the performer tool — see PerformerHubDetail's Props. */
    onPerformerEdit?: PerformerEditSink;
    /** Fires with the tool being inspected, or null when the inspector closes. */
    onInspectorChange?: (tool: SceneControlTool | null) => void;
    /**
     * One rail entry and one panel this host contributes, for a surface the
     * viewer has no concept of. Both are required together; the panel renders
     * in the inspector's own column and is mutually exclusive with the viewer's
     * tools, so the right edge never holds two open panels.
     */
    hostTool?: SceneControlHostTool | null;
    /**
     * Receives a close callback, because this component owns whether the panel
     * is open. A host panel's own close button has to route back through that
     * owner rather than keeping a second copy of the open state.
     */
    hostPanel?: Snippet<[() => void, boolean]>;
    hostPanelTitle?: string;
    hostPanelOpen?: boolean;
    /** Fires when the host panel opens or closes. */
    onHostPanelChange?: (open: boolean) => void;
    /** Compact sheets are independent from the desktop rail. Hosts can use
     *  this signal to animate surrounding chrome out of their way. */
    onCompactSheetChange?: (sheet: "performer" | "scene" | null) => void;
    /**
     * Fires when the performer edit view opens or closes. The sequence viewer
     * hides its header, its "Made with" line and its mode bar meanwhile, as it
     * does for practice. Chrome that steps aside like that carries
     * `data-performer-edit-yields`, inside an ancestor marked
     * `data-performer-edit-frame`, so the view can plan for the room it gains.
     */
    onPerformerEditChange?: (open: boolean) => void;
  }

  let {
    bpm,
    unrealDisabledReason = null,
    onSettingChange,
    onAction,
    onLayoutChange,
    showCompactPlayback = false,
    isPlaying = false,
    onPlaybackToggle,
    onStepForward,
    onStepBackward,
    topOffset = "12px",
    topLeftOffset,
    bottomOffset,
    leftOffset = "0.75rem",
    allowSaveScene = true,
    onPerformerEdit,
    onInspectorChange,
    onCompactSheetChange,
    onPerformerEditChange,
    hostTool = null,
    hostPanel,
    hostPanelTitle = "Scene editor",
    hostPanelOpen = $bindable(false),
    onHostPanelChange,
  }: Props = $props();

  let workspaceWidth = $state(0);
  let workspaceHeight = $state(0);
  let workspaceEl = $state<HTMLElement | null>(null);
  let activeTool = $state<SceneControlTool | null>(null);
  // The performer tool the panel shows. Clicking a performer on the stage
  // reopens the last one used.
  let performerTab = $state<PerformerHubTab>("prop");
  // The rail folds into two columns on a short window; everything that keeps
  // clear of it moves over by one button.
  let railColumns = $state<1 | 2>(1);
  const railWidth = $derived(railColumns === 2 ? "8.25rem" : "4.75rem");
  let panelEl = $state<HTMLElement | null>(null);
  let performerBarEl = $state<HTMLElement | null>(null);
  let interactionHintEl = $state<HTMLElement | null>(null);
  let saveSceneOpen = $state(false);
  let showInteractionHint = $state(false);
  let interactionAnnouncement = $state("");
  let compactSheet = $state<"performer" | "scene" | null>(null);
  let performerOpenRequest = $state(0);
  let performerCloseRequest = $state(0);
  let closeSheetsRequest = $state(0);
  const viewer = getViewer3DContext();
  let lastPlacementRequest = $state(viewer.performerPlacementRequest);

  $effect(() => {
    const request = viewer.performerPlacementRequest;
    if (request === lastPlacementRequest) return;
    lastPlacementRequest = request;
    // The edit view leaves the stage visible, so it stays open for the tap.
    if (untrack(() => editLatched)) return;
    activeTool = null;
    hostPanelOpen = false;
    performerCloseRequest += 1;
    closeSheetsRequest += 1;
  });

  onMount(() => {
    showInteractionHint =
      localStorage.getItem("tka-performer-direct-manipulation-hint") !==
      "dismissed";
    const dismissHint = () => (showInteractionHint = false);
    const announce = (event: Event) => {
      interactionAnnouncement = (event as CustomEvent<string>).detail;
    };
    const openDirectlySelectedPerformer = (event: Event) => {
      const { selectedPerformerIndices, openInspector } = (
        event as CustomEvent<DirectPerformerSelectionDetail>
      ).detail;
      if (workspaceEl?.closest("[inert], [aria-hidden='true']")) return;

      if (selectedPerformerIndices.length === 0 || !openInspector) {
        if (activeTool === "performer") activeTool = null;
        performerCloseRequest += 1;
        return;
      }

      if (layout.presentation === "compact") performerOpenRequest += 1;
      else chooseTool("performer");
    };
    window.addEventListener(
      "tka-performer-interaction-hint-dismissed",
      dismissHint
    );
    window.addEventListener("tka-performer-interaction-announcement", announce);
    window.addEventListener(
      DIRECT_PERFORMER_SELECTION_EVENT,
      openDirectlySelectedPerformer
    );
    return () => {
      window.removeEventListener(
        "tka-performer-interaction-hint-dismissed",
        dismissHint
      );
      window.removeEventListener(
        "tka-performer-interaction-announcement",
        announce
      );
      window.removeEventListener(
        DIRECT_PERFORMER_SELECTION_EVENT,
        openDirectlySelectedPerformer
      );
    };
  });

  function openSaveScene(): void {
    activeTool = null;
    hostPanelOpen = false;
    saveSceneOpen = true;
  }

  // One panel at a time in the right column. Choosing a viewer tool closes the
  // host's panel and choosing the host's closes the viewer tool, so the edge
  // never stacks two.
  function chooseTool(tool: SceneControlTool | null): void {
    activeTool = tool;
    if (tool !== null) hostPanelOpen = false;
  }

  function choosePerformerTool(tab: PerformerHubTab): void {
    if (activeTool === "performer" && performerTab === tab) {
      chooseTool(null);
      return;
    }
    performerTab = tab;
    chooseTool("performer");
  }

  function toggleHostPanel(): void {
    hostPanelOpen = !hostPanelOpen;
    if (hostPanelOpen) activeTool = null;
  }

  function closeHostPanel(): void {
    hostPanelOpen = false;
  }

  const inspectorUsesDock = $derived(
    activeTool === "performer" || activeTool === "dev" || hostPanelOpen
  );
  const rightColumnOpen = $derived(activeTool !== null || hostPanelOpen);

  // The viewer's popover slot (the timeline's tempo panel, the header info
  // chip) and this column take turns: the panel that opens last closes the
  // other, so neither is left drawn over the scene tiles.
  $effect(() => {
    if (!rightColumnOpen && compactSheet === null) return;
    untrack(() => {
      if (viewer.activePopover !== null) viewer.closePopover();
    });
  });
  $effect(() => {
    if (viewer.activePopover === null) return;
    untrack(() => {
      if (!rightColumnOpen && compactSheet === null) return;
      activeTool = null;
      hostPanelOpen = false;
      closeSheetsRequest += 1;
    });
  });

  // ─── The performer edit view ───
  // The host chrome that steps aside while it is open, measured where it is
  // drawn, and how much of it there was when the view opened.
  let chromeInTheWay = $state<SceneControlSize>({ width: 0, height: 0 });
  let chromeYielded = $state<SceneControlSize>({ width: 0, height: 0 });
  // Whether the view is open, as last settled. The decision below reads it,
  // and whether the view is open reads the decision, so it is written by an
  // effect rather than derived: no cycle.
  let editLatched = $state(false);

  /**
   * The chrome still in the way: rows above or below (`data-performer-edit-yields`)
   * take height, a side rail (`data-performer-edit-yields="width"`) width.
   */
  function measureChromeInTheWay(): SceneControlSize {
    const frame = workspaceEl?.closest("[data-performer-edit-frame]");
    const size = { width: 0, height: 0 };
    if (!frame) return size;
    for (const element of frame.querySelectorAll<HTMLElement>(
      "[data-performer-edit-yields]"
    )) {
      if (element.dataset.performerEditYields === "width") {
        size.width += element.offsetWidth;
      } else {
        size.height += element.offsetHeight;
      }
    }
    return size;
  }

  const editFrame = $derived(
    performerEditFrameSize(
      { width: workspaceWidth, height: workspaceHeight },
      chromeInTheWay
    )
  );
  // Open, the presentation is decided from the workspace as it would be with
  // the chrome back, so opening never decides itself away; see
  // sceneControlDecisionSize.
  const decisionSize = $derived(
    editLatched
      ? sceneControlDecisionSize(editFrame, true, chromeYielded)
      : { width: workspaceWidth, height: workspaceHeight }
  );

  const layout = $derived(
    resolveSceneControlLayout(
      decisionSize.width,
      decisionSize.height,
      rightColumnOpen,
      inspectorUsesDock,
      railColumns === 2 ? RAIL_SECOND_COLUMN_WIDTH : 0
    )
  );
  const performerEditOpen = $derived(
    usesPerformerEditView(layout.presentation) &&
      ((layout.presentation === "compact" && compactSheet === "performer") ||
        (layout.presentation === "overlay" && activeTool === "performer"))
  );
  const editMetrics = $derived(
    performerEditMetrics(editFrame.width, editFrame.height)
  );
  let editCastRowEl = $state<HTMLElement | null>(null);

  function isModalTarget(target: EventTarget | null): boolean {
    return (
      target instanceof Element &&
      target.closest(
        "dialog, [role='dialog'], [role='alertdialog'], [data-dialog-content]"
      ) !== null
    );
  }

  function closeInspector(): void {
    activeTool = null;
    hostPanelOpen = false;
  }

  function finishMultiSelection(): void {
    if (viewer.selectedPerformerIndices.length === 0) return;
    viewer.setPerformerSelectionMode(false);
    if (layout.presentation === "compact") performerOpenRequest += 1;
    else chooseTool("performer");
  }

  function cancelMultiSelection(): void {
    viewer.setPerformerSelectionMode(false);
    viewer.clearPerformerSelection();
    if (activeTool === "performer") activeTool = null;
    performerCloseRequest += 1;
  }

  function handleCompactSheetChange(sheet: "performer" | "scene" | null): void {
    compactSheet = sheet;
    if (sheet !== null) hostPanelOpen = false;
  }

  let reportedCompactSheet: "performer" | "scene" | null = null;
  $effect(() => {
    // A host editor needs the same room above the transport as scene settings.
    const sheet =
      layout.presentation === "compact" && hostPanelOpen
        ? "scene"
        : compactSheet;
    if (sheet === reportedCompactSheet) return;
    reportedCompactSheet = sheet;
    onCompactSheetChange?.(sheet);
  });

  const dismiss = createSheetDismiss(
    closeInspector,
    () => panelEl,
    isModalTarget
  );

  // activeTool moves from four places (rail selection, close, save-scene, and
  // the compact reset below), so the notification hangs off the value rather
  // than off each mutation site.
  let lastReportedTool: SceneControlTool | null = null;
  $effect(() => {
    const current = activeTool;
    if (current === lastReportedTool) return;
    lastReportedTool = current;
    onInspectorChange?.(current);
  });

  let lastReportedHostPanel = false;
  $effect(() => {
    const current = hostPanelOpen;
    if (current === lastReportedHostPanel) return;
    lastReportedHostPanel = current;
    if (current) {
      activeTool = null;
      closeSheetsRequest += 1;
    }
    onHostPanelChange?.(current);
  });

  let lastLayoutSignature = "";
  $effect(() => {
    const current: SceneControlLayout = performerEditOpen
      ? {
          ...layout,
          reservedWidth: editMetrics.reservedWidth,
          reservedBottom: editMetrics.reservedBottom,
        }
      : layout;
    const signature = `${current.presentation}:${current.panelWidth}:${current.reservedWidth}:${current.reservedBottom ?? 0}`;
    if (signature === lastLayoutSignature) return;
    lastLayoutSignature = signature;
    onLayoutChange?.(current);
  });

  // Opening: note the chrome that is about to step aside, tell the host, and
  // keep measuring it while it animates out (or back in on close), so the
  // planned space holds still through the move.
  let chromeFrame: number | null = null;
  function followChrome(until: number): void {
    if (chromeFrame !== null) cancelAnimationFrame(chromeFrame);
    const tick = () => {
      chromeInTheWay = measureChromeInTheWay();
      chromeFrame =
        performance.now() < until ? requestAnimationFrame(tick) : null;
    };
    tick();
  }

  $effect(() => {
    const open = performerEditOpen;
    if (open === untrack(() => editLatched)) return;
    untrack(() => {
      if (open) {
        chromeYielded = measureChromeInTheWay();
        chromeInTheWay = chromeYielded;
        // Nothing chosen: the view opens on everyone, whom every tool edits.
        if (viewer.selectedPerformerIndices.length === 0) {
          viewer.selectAllPerformers();
        }
      } else {
        chromeYielded = { width: 0, height: 0 };
      }
      editLatched = open;
      viewer.setPerformerEditViewOpen(open);
      onPerformerEditChange?.(open);
      followChrome(performance.now() + DURATION.emphasis + 250);
      if (open) beginEditCamera();
      else endEditCamera();
    });
  });

  onMount(() => () => {
    if (chromeFrame !== null) cancelAnimationFrame(chromeFrame);
    if (editLatched) {
      viewer.setPerformerEditViewOpen(false);
      onPerformerEditChange?.(false);
    }
  });

  // An open edit carries across a change of layout (the window turned, a
  // Fold unfolded): the same performer and tool, in the docked column or the
  // edit view, whichever the new size takes. Read before the old layout's
  // controls unmount and report themselves closed.
  let presentationWas = untrack(() => layout.presentation);
  let reopenSheet = $state<"performer" | null>(null);
  $effect.pre(() => {
    const presentation = layout.presentation;
    if (presentation === presentationWas) return;
    const from = presentationWas;
    presentationWas = presentation;
    untrack(() => {
      const performerWasOpen =
        from === "compact"
          ? compactSheet === "performer"
          : activeTool === "performer";
      if (!performerWasOpen) return;
      if (presentation === "compact") reopenSheet = "performer";
      else chooseTool("performer");
    });
  });
  $effect(() => {
    if (compactSheet === "performer") reopenSheet = null;
  });

  function closePerformerEdit(): void {
    if (layout.presentation === "compact") performerCloseRequest += 1;
    else if (activeTool === "performer") activeTool = null;
  }

  // ─── The edit view's camera ───
  // On open and whenever another performer is picked, the camera moves to fit
  // them, prop reach included, in the stage left between the cast row and the
  // play bar, keeping his viewing direction. On the Character tool the body is
  // the subject. If he drags or zooms, his view stays until he picks another
  // performer. Done returns the view he had, unless he moved it meanwhile.
  type CameraPose = NonNullable<typeof viewer.cameraSnapshot>;
  let cameraBeforeEdit: CameraPose | null = null;
  let cameraHeld = false;
  let cameraMovedInEdit = false;
  let framedSelection = "";
  let framedSubject: SceneStageSubject = "cast";
  let framedSize = { width: 0, height: 0 };

  function copyPose(snapshot: CameraPose | null | undefined): CameraPose | null {
    return snapshot
      ? {
          ...snapshot,
          position: { ...snapshot.position },
          target: { ...snapshot.target },
        }
      : null;
  }

  const GESTURE_SETTLE_MS = 160;
  /** Each framing of ours, counted, so a gesture can tell it overlapped one. */
  let framingSerial = 0;

  function beginEditCamera(): void {
    cameraBeforeEdit = copyPose(viewer.cameraSnapshot);
    cameraHeld = false;
    cameraMovedInEdit = false;
    framedSelection = "";
    framedSize = { width: 0, height: 0 };
  }

  function endEditCamera(): void {
    if (cameraBeforeEdit && !cameraMovedInEdit) {
      // A layout change that hands the edit to the docked column (a Fold
      // unfolded) frames the cast for that column; the view from the smaller
      // screen would not suit it.
      if (layout.presentation === "docked") {
        requestAnimationFrame(frameDockedStage);
      } else {
        viewer.restoreCamera(cameraBeforeEdit);
      }
    }
    cameraBeforeEdit = null;
    cameraHeld = false;
  }

  /** The play bar at the stage's foot, which the stage keeps when it shrinks. */
  function measureTransportHeight(): number {
    const surface = workspaceEl?.closest(
      "[data-motion-surface], [data-viewer-3d-fullscreen]"
    );
    const transport = surface?.querySelector<HTMLElement>(
      ".viewer-3d-canvas .timeline-anchor"
    );
    return transport?.offsetHeight ?? 0;
  }

  function frameEditedPerformers(subject: SceneStageSubject): void {
    if (!workspaceEl || !editLatched) return;
    const metrics = editMetrics;
    const stageWidth = Math.max(1, editFrame.width - metrics.reservedWidth);
    const stageHeight = Math.max(
      1,
      editFrame.height - metrics.reservedBottom - measureTransportHeight()
    );
    const workspaceTop = workspaceEl.getBoundingClientRect().top;
    const castRowBottom = editCastRowEl
      ? editCastRowEl.getBoundingClientRect().bottom - workspaceTop + 8
      : 0;
    // Upright, the name control can sit over the stage's foot; keep the
    // subject above it.
    const nameEl = workspaceEl
      .closest("[data-motion-surface], [data-viewer-3d-fullscreen]")
      ?.querySelector<HTMLElement>("[data-performer-edit-name]");
    const nameBar = nameEl ? nameEl.offsetHeight + 16 : 0;
    framingSerial += 1;
    viewer.frameEditedPerformers(
      sceneStageFramingAspect(stageWidth, stageHeight),
      subject,
      stageBarShares(stageHeight, castRowBottom, nameBar)
    );
  }

  // Development only: what the edit view framed, for the fold checks
  // (E:/tka-studio/tools/viewer-boot/fold-shots.mjs), which project the box
  // through the live camera and test it against the free stage.
  if (import.meta.env.DEV && typeof window !== "undefined") {
    onMount(() => {
      const probe = () => ({
        open: editLatched,
        camera: viewer.cameraSnapshot,
        subject: performerTab === "character" ? "bodies" : "cast",
        box: viewer.editedCastFrameBox(performerTab === "character"),
        selected: [...viewer.selectedPerformerIndices],
        // Where each performer stands, so a check can tap one on the stage.
        standing: viewer.performerManager.performers.map((performer) => ({
          x: performer.position.x,
          z: performer.position.z,
        })),
        castRowBottom: editCastRowEl?.getBoundingClientRect().bottom ?? null,
        fovDeg: 50,
      });
      (window as unknown as Record<string, unknown>).__performerEditProbe =
        probe;
      return () => {
        delete (window as unknown as Record<string, unknown>)
          .__performerEditProbe;
      };
    });
  }

  // His gesture counts only if it really moved the camera: a tap goes
  // through the camera controls too, and a tap must not keep the edit's shot
  // after Done. Pinch and wheel end the same way. A gesture that began before
  // the view opened (the tap that opened it), overlapped a framing of ours, or
  // only let our framing arrive is not his move. The end pose is read a beat
  // after release, once both renderers have reported it.
  let gestureStart: CameraPose | null = null;
  let gestureFraming = 0;
  $effect(() => {
    const dragging = viewer.isCameraDragging;
    untrack(() => {
      if (dragging) {
        gestureStart = editLatched ? copyPose(viewer.cameraSnapshot) : null;
        gestureFraming = framingSerial;
        return;
      }
      const start = gestureStart;
      gestureStart = null;
      if (!editLatched || !start) return;
      setTimeout(() => {
        if (!editLatched || gestureFraming !== framingSerial) return;
        const end = viewer.cameraSnapshot;
        if (
          cameraPoseMoved(start, end) &&
          (!viewer.lastCameraAim || cameraPoseMoved(viewer.lastCameraAim, end))
        ) {
          cameraHeld = true;
          cameraMovedInEdit = true;
        }
      }, GESTURE_SETTLE_MS);
    });
  });

  $effect(() => {
    if (!editLatched) return;
    const selection = viewer.selectedPerformerIndices.join(",");
    const subject: SceneStageSubject =
      performerTab === "character" ? "bodies" : "cast";
    const size = { width: editFrame.width, height: editFrame.height };
    const performerCount = viewer.performerManager.performers.length;
    if (size.width <= 0 || size.height <= 0 || performerCount === 0) return;
    untrack(() => {
      const picked = selection !== framedSelection;
      const resized =
        Math.abs(size.width - framedSize.width) > 24 ||
        Math.abs(size.height - framedSize.height) > 24;
      const subjectChanged = subject !== framedSubject;
      if (picked) cameraHeld = false;
      if (!picked && (cameraHeld || (!resized && !subjectChanged))) return;
      framedSelection = selection;
      framedSubject = subject;
      framedSize = size;
      // The cast row is laid out by the frame after the view opens.
      requestAnimationFrame(() => frameEditedPerformers(subject));
    });
  });

  // A placed or dragged performer can walk out of the shot: once the move
  // ends, frame again, unless he has the camera.
  let framedMoves = -1;
  $effect(() => {
    const moves = viewer.spatialEditCount;
    if (!editLatched) {
      framedMoves = -1;
      return;
    }
    untrack(() => {
      if (framedMoves === -1 || moves === framedMoves) {
        framedMoves = moves;
        return;
      }
      framedMoves = moves;
      if (cameraHeld) return;
      const subject: SceneStageSubject =
        performerTab === "character" ? "bodies" : "cast";
      requestAnimationFrame(() => frameEditedPerformers(subject));
    });
  });

  // A longer prop or a wider reach can push the tips out of the shot. Once
  // the change settles, fit again, unless he has the camera.
  let reachTimer: ReturnType<typeof setTimeout> | undefined;
  let framedReach = "";
  $effect(() => {
    if (!editLatched) {
      framedReach = "";
      return;
    }
    const selected = viewer.selectedPerformerIndices;
    const performers = viewer.performerManager.performers;
    const edited =
      selected.length > 0
        ? selected.map((index) => performers[index]).filter(Boolean)
        : performers;
    const reach = edited
      .map(
        (performer) =>
          `${Math.round(performer.staffLength * 50)}:${Math.round(
            performer.handDistance.left * 50
          )}:${Math.round(performer.handDistance.right * 50)}`
      )
      .join(",");
    untrack(() => {
      if (framedReach === "" || cameraHeld) {
        framedReach = reach;
        return;
      }
      if (reach === framedReach) return;
      clearTimeout(reachTimer);
      reachTimer = setTimeout(() => {
        framedReach = reach;
        if (!cameraHeld && editLatched) frameEditedPerformers(framedSubject);
      }, 400);
    });
    return () => clearTimeout(reachTimer);
  });

  // A compact workspace has its own sheet state. Clearing the desktop tool
  // prevents a stale inspector from reopening when a split pane grows again.
  $effect(() => {
    if (layout.presentation === "compact") {
      activeTool = null;
    }
  });

  let selectionModeWasActive = false;
  $effect(() => {
    const isActive = viewer.performerSelectionMode;
    if (!isActive || selectionModeWasActive) {
      selectionModeWasActive = isActive;
      return;
    }
    selectionModeWasActive = true;
    if (activeTool === "performer") activeTool = null;
    if (hostPanelOpen) hostPanelOpen = false;
    performerCloseRequest += 1;
  });

  // What is drawn over the stage's top and bottom edges, read where it is
  // drawn: the performer bar (and its first-visit hint) from the top, the
  // room the host keeps for its transport from the bottom.
  function measureStageBars(): StageBars {
    if (!workspaceEl) return { top: 0, bottom: 0 };
    const stageTop = workspaceEl.getBoundingClientRect().top;
    const topBar = interactionHintEl ?? performerBarEl;
    return stageBarShares(
      workspaceHeight,
      topBar ? topBar.getBoundingClientRect().bottom - stageTop : 0,
      panelEl ? Number.parseFloat(getComputedStyle(panelEl).bottom) : 0
    );
  }

  // The stage refits when a dock gives it a new width, and again when the
  // docked panel starts or stops choosing a character: the body is then the
  // subject and stands as large as the stage allows between those bars.
  let dockWasOpen = false;
  let stageSubjectWas: SceneStageSubject = "cast";
  function frameDockedStage(): void {
    if (workspaceHeight <= 0) return;
    const dockIsOpen =
      layout.presentation === "docked" && layout.reservedWidth > 0;
    const stageSubject = sceneStageSubject(dockIsOpen, activeTool, performerTab);
    const stageWidth = Math.max(
      1,
      workspaceWidth - (dockIsOpen ? layout.reservedWidth : 0)
    );
    viewer.frameAllPerformers(
      sceneStageFramingAspect(stageWidth, workspaceHeight),
      true,
      stageSubject,
      stageSubject === "bodies" ? measureStageBars() : undefined
    );
  }
  $effect(() => {
    const dockIsOpen =
      layout.presentation === "docked" && layout.reservedWidth > 0;
    const stageSubject = sceneStageSubject(dockIsOpen, activeTool, performerTab);
    if (
      (dockIsOpen !== dockWasOpen || stageSubject !== stageSubjectWas) &&
      workspaceHeight > 0
    ) {
      untrack(frameDockedStage);
    }
    dockWasOpen = dockIsOpen;
    stageSubjectWas = stageSubject;
  });
</script>

<svelte:window
  onpointerdowncapture={(event) => {
    if (
      rightColumnOpen &&
      layout.presentation === "overlay" &&
      !performerEditOpen
    ) {
      dismiss.onBackdropPointerDown(event);
    }
  }}
  onkeydown={(event) => {
    if (
      event.key === "Escape" &&
      performerEditOpen &&
      !viewer.performerSelectionMode &&
      !event.defaultPrevented &&
      !shouldDeferEscapeShortcut(document) &&
      !isModalTarget(event.target)
    ) {
      closePerformerEdit();
      event.preventDefault();
      event.stopPropagation();
    } else if (
      event.key === "Escape" &&
      viewer.performerSelectionMode &&
      !shouldDeferEscapeShortcut(document) &&
      !isModalTarget(event.target)
    ) {
      viewer.setPerformerSelectionMode(false);
      event.preventDefault();
      event.stopPropagation();
    } else if (
      rightColumnOpen &&
      !shouldDeferEscapeShortcut(document) &&
      !isModalTarget(event.target)
    ) {
      dismiss.onKeydown(event);
    }
  }}
/>

<div
  class="scene-control-workspace"
  class:docked={layout.presentation === "docked"}
  class:overlay={layout.presentation === "overlay"}
  class:compact={layout.presentation === "compact"}
  class:compact-sheet-open={compactSheet !== null ||
    (hostPanelOpen && layout.presentation === "compact")}
  class:performer-editing={performerEditOpen}
  bind:this={workspaceEl}
  bind:clientWidth={workspaceWidth}
  bind:clientHeight={workspaceHeight}
  data-scene-control-workspace
  data-presentation={layout.presentation}
  data-open={rightColumnOpen || undefined}
  style:--scene-controls-top={topOffset}
  style:--scene-performer-bar-top={topLeftOffset ?? topOffset}
  style:--scene-controls-bottom={bottomOffset}
  style:--scene-controls-left={leftOffset}
  style:--scene-inspector-width="{layout.panelWidth}px"
  style:--scene-rail-width={railWidth}
  style:--scene-right-occupied={rightColumnOpen
    ? `calc(${railWidth} + ${layout.panelWidth}px)`
    : railWidth}
>
  {#if layout.presentation === "compact"}
    <div class="compact-controls">
      <MobileSceneControls
        showPlayback={showCompactPlayback}
        {isPlaying}
        {onPlaybackToggle}
        {onStepForward}
        {onStepBackward}
        {onSettingChange}
        {onPerformerEdit}
        openPerformerRequest={performerOpenRequest}
        closePerformerRequest={performerCloseRequest}
        {closeSheetsRequest}
        onSheetChange={handleCompactSheetChange}
        performerSheet={false}
        initialSheet={reopenSheet}
      />
      {#if hostPanel}
        <BottomSheet
          open={hostPanelOpen}
          title={hostPanelTitle}
          onClose={closeHostPanel}
        >
          {@render hostPanel(closeHostPanel, true)}
        </BottomSheet>
      {/if}
    </div>
  {:else if !performerEditOpen}
    <!-- Choosing who you are editing changes the 3D scene, not just a panel, so
         it lives beside the scene and stays put while tools come and go. The
         canvas already selects performers on click
         (Viewer3DScene's onPointerDown); this is the same act, reachable
         without hunting for a performer in the frame. -->
    <div class="performer-bar-anchor" bind:this={performerBarEl}>
      <PerformerSpine
        {onSettingChange}
        onScopeSelect={() =>
          chooseTool(
            viewer.selectedPerformerIndices.length > 0 ? "performer" : null
          )}
      />
      {#if showInteractionHint}
        <p
          class="interaction-hint"
          bind:this={interactionHintEl}
          transition:flyFade
        >
          Click to edit · Ctrl/Cmd-click to select several · drag to move
        </p>
      {/if}
    </div>

    <SceneControlRail
      {unrealDisabledReason}
      renderMode="3d"
      {activeTool}
      {onSettingChange}
      {topOffset}
      {bottomOffset}
      onToolSelect={chooseTool}
      onColumnsChange={(columns) => (railColumns = columns)}
      {performerTab}
      onPerformerToolSelect={choosePerformerTool}
      onOpenSaveScene={allowSaveScene ? openSaveScene : undefined}
      hostTool={hostPanel ? hostTool : null}
      hostToolActive={hostPanelOpen}
      onHostToolSelect={toggleHostPanel}
    />

    {#if activeTool}
      <div
        class="inspector-anchor"
        data-tool={activeTool}
        bind:this={panelEl}
        transition:dockSlide={{ duration: DURATION.emphasis, distance: 24 }}
      >
        <SceneControlInspector
          tool={activeTool}
          {performerTab}
          onClose={closeInspector}
          {onSettingChange}
          {onPerformerEdit}
          onOpenSaveScene={allowSaveScene ? openSaveScene : undefined}
        />
      </div>
    {:else if hostPanelOpen && hostPanel}
      <div
        class="inspector-anchor"
        data-tool={hostTool?.id ?? "host"}
        bind:this={panelEl}
        transition:dockSlide={{ duration: DURATION.emphasis, distance: 24 }}
      >
        {@render hostPanel(closeHostPanel, false)}
      </div>
    {/if}
  {/if}

  {#if performerEditOpen}
    <PerformerEditView
      metrics={editMetrics}
      bind:activeTab={performerTab}
      bind:castRow={editCastRowEl}
      onDone={closePerformerEdit}
      {onSettingChange}
      {onPerformerEdit}
    />
  {/if}

  {#if viewer.performerSelectionMode}
    <div class="selection-toolbar-anchor" transition:growFade={{ axis: "y" }}>
      <SelectionToolbar
        selectedCount={viewer.selectedPerformerIndices.length}
        totalCount={viewer.performerManager.performers.length}
        primaryLabel="Done"
        primaryIcon="fa-check"
        onPrimaryAction={finishMultiSelection}
        secondaryLabel="Cancel"
        secondaryIcon="fa-xmark"
        onSecondaryAction={cancelMultiSelection}
        secondaryDisabledWhenEmpty={false}
        showExitAction={false}
        onSelectAll={() => viewer.selectAllPerformers()}
        onClearSelection={() => viewer.clearPerformerSelection()}
        onExitSelection={cancelMultiSelection}
      />
    </div>
  {/if}
</div>

<div class="sr-only" aria-live="polite">{interactionAnnouncement}</div>

{#if allowSaveScene}
  <SaveSceneModal
    bind:open={saveSceneOpen}
    {bpm}
    {onSettingChange}
    {onAction}
  />
{/if}

<style>
  .scene-control-workspace {
    position: absolute;
    inset: 0;
    z-index: 20;
    min-width: 0;
    min-height: 0;
    pointer-events: none;
  }

  /* Compact sheets own the stage while they are open. A host transport may
     otherwise sit above this entire stacking context and cover the sheet's
     tabs even though the sheet itself has a higher local z-index. */
  .scene-control-workspace.compact-sheet-open,
  .scene-control-workspace.performer-editing {
    z-index: 40;
  }

  .scene-control-workspace :global(button),
  .scene-control-workspace :global([role="button"]),
  .scene-control-workspace :global([role="dialog"]),
  .inspector-anchor {
    pointer-events: auto;
  }

  /* Sits opposite the rail, clear of the inspector column when one is open, and
     content-sized so a solo scene shows two chips rather than an empty strip. */
  .performer-bar-anchor {
    position: absolute;
    top: var(--scene-performer-bar-top, var(--scene-controls-top, 0.75rem));
    left: var(--scene-controls-left, 0.75rem);
    z-index: 28;
    display: flex;
    max-width: calc(
      100% - var(--scene-controls-left, 0.75rem) -
        var(--scene-right-occupied, 4.75rem)
    );
    min-width: 0;
    padding: 0.5rem;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.14));
    border-radius: 1rem;
    background: var(--theme-panel-bg, #0c0e16);
    box-shadow: var(--theme-panel-shadow, 0 1.25rem 4rem rgba(0, 0, 0, 0.62));
    pointer-events: auto;
  }

  .interaction-hint {
    position: absolute;
    top: calc(100% + 0.5rem);
    left: 0;
    width: max-content;
    max-width: min(22rem, 80vw);
    margin: 0;
    padding: 0.45rem 0.7rem;
    border-radius: 0.65rem;
    background: var(--theme-panel-bg, #0c0e16);
    color: var(--theme-text, #fff);
    box-shadow: var(--theme-panel-shadow, 0 1rem 3rem rgba(0, 0, 0, 0.5));
    font-size: var(--font-size-compact, 0.75rem);
    line-height: 1.35;
    pointer-events: none;
  }

  .sr-only {
    position: fixed;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .performer-bar-anchor > :global(*) {
    min-width: 0;
  }

  .inspector-anchor {
    position: absolute;
    top: var(--scene-controls-top, 0.75rem);
    right: var(--scene-rail-width, 4.75rem);
    bottom: var(--scene-controls-bottom, 5.5rem);
    z-index: 29;
    transition: right var(--duration-normal) var(--ease-standard);
    width: var(--scene-inspector-width);
    min-width: 0;
    overflow: visible;
  }

  .inspector-anchor > :global(*) {
    width: var(--scene-inspector-width);
    max-height: 100%;
  }

  /* Spans the workspace so the bottom sheets (absolute descendants) are
     bounded by the 3D pane, never the viewport — a viewport-fixed sheet
     slides under the app shell's side/bottom navigation. The action bar
     positions itself inside via MobileSceneControls' bar cluster. */
  .compact-controls {
    position: absolute;
    inset: 0;
    z-index: 30;
    pointer-events: none;
  }

  .selection-toolbar-anchor {
    position: absolute;
    right: max(0.75rem, env(safe-area-inset-right));
    bottom: calc(var(--scene-controls-bottom, 5.5rem) + 0.75rem);
    left: max(0.75rem, env(safe-area-inset-left));
    z-index: 35;
    max-width: 46rem;
    margin-inline: auto;
    overflow: hidden;
    border: 1px solid var(--theme-stroke-strong);
    border-radius: 1rem;
    background: var(--theme-panel-bg);
    box-shadow: var(--theme-panel-shadow);
    pointer-events: auto;
    container: gallery / inline-size;
  }

  @media (prefers-reduced-motion: reduce) {
    .inspector-anchor {
      transition: none;
    }
  }
</style>
