<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { onDestroy, onMount } from "svelte";
  import DisplayTilePreview from "./DisplayTilePreview.svelte";
  import MenuItemChipRow from "#lib/shared/components/context-menu/MenuItemChipRow.svelte";
  import type { ContextMenuItem } from "#lib/shared/components/context-menu/context-menu-types.js";
  import { getAnimationVisibilityManager } from "../../state/animation-visibility-state.svelte";
  import type { AnimationVisibilityStateManager } from "../../state/animation-visibility-state.svelte";
  import { getAnimationVisibilityContext } from "../../state/animation-visibility-context";
  import { getAnimationScopeContext } from "../../state/animation-scope-context";
  import { animationSettings } from "../../state/animation-settings-state.svelte";
  import type { AnimationSettingsState } from "../../state/animation-settings-state.svelte";
  import {
    resolveEffectivePropsVisibility,
    toggleEffectivePropsVisibility,
  } from "../../state/effective-prop-visibility";
  import { tryGetViewerVisibilityContext } from "#lib/shared/sequence-viewer/context/viewer-visibility-context.js";
  import type { ViewerControlSink } from "#lib/shared/sequence-viewer/domain/viewer-control-analytics.js";
  import { reportViewerControlChange } from "#lib/shared/sequence-viewer/domain/viewer-control-analytics.js";
  import {
    COMPACT_MAX_ART,
    COMPACT_MIN_ART,
    compactDisplayArt,
    compactDisplayColumns,
    fitDisplayGrid,
    fitDisplayRoom,
  } from "../../domain/display-grid-fit";

  let {
    /** Show per-color prop (Left/Right) chips. Only surfaces without a header
     *  motion-visibility control set this (landing spinner). When true and the
     *  viewer-visibility context is present, the two prop chips replace the
     *  master "Props" toggle. */
    showMotionVisibility = false,
    /** The loaded sequence, so the word, glyph, and mandala tiles preview THIS
     *  sequence rather than a stand-in. Hosts without one still get every
     *  other tile; those three fall back to representative content. */
    sequence = null,
    /** Current prop type, so the Props tile shows the pair actually on canvas. */
    propType,
    /** The host gives this panel a definite height. The desktop sidebar does;
     *  the mobile dock's tray is capped by max-height and sized by its content,
     *  so it does not. Where the height is real the grid picks its columns and
     *  its picture size from the box's SHAPE — a tall narrow column gets two
     *  columns of big pictures rather than four columns of small ones with a
     *  third of the column empty underneath. Where it is not, the width-only
     *  rules below apply unchanged. */
    fill = false,
    /** With `fill`: the box is bounded by something else on screen (the
     *  motion-path studio's card matches the canvas beside it), not a rail
     *  as tall as the window. The pictures then take the room the box has
     *  instead of the short-side share that keeps a free-standing rail's
     *  toggles modest, so the grid spends the card rather than sitting in
     *  the middle of it. */
    grow = false,
    /** With `fill`: the tiles share the whole box instead of sitting square in
     *  its middle, so a host whose panel has room to spare (Post Studio's side
     *  tool panel) shows bigger buttons rather than empty space below them.
     *  The arrangement and the picture size are still the fitted ones. */
    stretch = false,
    /** With `fill`: the page is this panel's alone (the Shape Engine's
     *  Customize workspace, pages as tabs). The fitted rows share the whole
     *  box as under `stretch`, a short last row sits centred, half a tile
     *  in where it must, and the names are at reading size. */
    share = false,
    /** The host scrolls this panel inside a box it does not size (Post
     *  Studio's tool panel body), so there is no definite height to fit to.
     *  The tiles become short, in two rows where the width allows, and the
     *  picture size is chosen so that everything the scroller holds fits its
     *  visible height. Where it cannot (a very short window) the pictures stop
     *  at a size that still reads and the host scrolls. With `fill`, keeps the
     *  compact padding but fits the arrangement to both dimensions. Ignored
     *  with the per-hand chips. */
    compact = false,
    /** With `fill`: a host that never scrolls (a guide screen). Every tile
     *  stays in the box however small the box is, sharing it, with no floor
     *  under the picture. */
    room = false,
    /** The host lays the tiles out: they join the shared `.rt-tile-grid`
     *  (rail-tile.css) and take its `--tile-grid-cols` and `--tile-grid-art`,
     *  so this panel's tiles match the host's other tile grids exactly
     *  (Settings → Display puts three side by side). Ignored with `fill`,
     *  `compact` or the per-hand chips. */
    hostSized = false,
    /** Small toggle chips (MenuItemChipRow: icon and label) instead of
     *  picture tiles, for a phone screen where the stage beside them is the
     *  hero (Settings → Display's drill-down screen). Takes precedence over
     *  the tile densities above; ignored with the per-hand chips. */
    chips: asChips = false,
    /** The four edge marks (TKA glyph, element, step number, word) describe a
     *  realized sequence. A host animating something that has no letter and no
     *  steps — the shape-matrix theory stage traces a bare spin ratio — turns
     *  them off rather than offering four tiles that toggle nothing. */
    showSequenceMarks = true,
    /** The word header is drawn by the host, not the canvas. A host that
     *  never shows one (a fill-mode player on a single transition) leaves the
     *  Word tile out rather than offering a toggle that changes nothing. */
    showWordToggle = true,
    /** The progress bar under the animation. A host whose own transport
     *  already shows where the loop is (the sequence viewer) leaves the tile
     *  out; the visibility key stays, so the Download video screen still
     *  seeds its progress bar from it. */
    showProgressToggle = true,
    /** The word header's parts (Level, LOOP, Turns, Reversals) as switches of
     *  their own, disabled while the header is off. With `chips` they follow
     *  the Word chip in the same row; with tiles they are one row of small
     *  chips labelled Header under the ten tiles, so the tiles keep their
     *  size and the stage above keeps its height. Settings → Display's
     *  animation section sets it; the canvas menus and rails keep their ten
     *  tiles. */
    showHeaderParts = false,
    /** A phone's bottom dock under a player that keeps its size: four tiles
     *  across, rows sharing the body's height up to 76px each, a short last
     *  row centred. Pure CSS; no measured fit. Ignored with `chips`. */
    dock = false,
    onSettingChange,
    visibilityManagerOverride,
    animationSettingsOverride,
  }: {
    showMotionVisibility?: boolean;
    sequence?: {
      word?: string | null;
      steps?: ReadonlyArray<{ letter?: string | null }> | null;
    } | null;
    propType?: string;
    fill?: boolean;
    grow?: boolean;
    stretch?: boolean;
    share?: boolean;
    compact?: boolean;
    room?: boolean;
    hostSized?: boolean;
    chips?: boolean;
    showSequenceMarks?: boolean;
    showWordToggle?: boolean;
    showProgressToggle?: boolean;
    showHeaderParts?: boolean;
    dock?: boolean;
    onSettingChange?: ViewerControlSink;
    visibilityManagerOverride?: AnimationVisibilityStateManager;
    animationSettingsOverride?: AnimationSettingsState;
  } = $props();

  const animationScope = getAnimationScopeContext();
  const vm =
    visibilityManagerOverride ??
    animationScope?.visibility ??
    getAnimationVisibilityContext() ??
    getAnimationVisibilityManager();
  const trailOnlyState =
    animationSettingsOverride ?? animationScope?.settings ?? animationSettings;
  const viewerVis = tryGetViewerVisibilityContext();
  const showPropChips = $derived(showMotionVisibility && viewerVis !== null);

  let gridVisible = $state(vm.isGridVisible());
  let tkaGlyph = $state(vm.getVisibility("tkaGlyph"));
  let elementalGlyph = $state(vm.getVisibility("elementalGlyph"));
  let propElementalGlyph = $state(vm.getVisibility("propElementalGlyph"));
  let stepNumbers = $state(vm.getVisibility("stepNumbers"));
  let progressBar = $state(vm.getVisibility("progressBar"));
  let propsVisibilityEnabled = $state(vm.getVisibility("props"));
  const propsVisible = $derived(
    resolveEffectivePropsVisibility(
      propsVisibilityEnabled,
      trailOnlyState.trail.hideProps
    )
  );
  let wordHeader = $state(vm.getVisibility("wordHeader"));
  let headerLevel = $state(vm.getVisibility("headerLevel"));
  let headerLoop = $state(vm.getVisibility("headerLoop"));
  let headerTurns = $state(vm.getVisibility("headerTurns"));
  let headerReversals = $state(vm.getVisibility("headerReversals"));
  let mandala = $state(vm.getVisibility("mandala"));
  let pathLines = $state(
    vm.getVisibility("leftPathLines") || vm.getVisibility("rightPathLines")
  );
  // Read for the previews, not toggled here: each tile draws the layer as the
  // canvas is currently configured to draw it.
  let gridMode = $state(vm.getGridMode());
  let pathShape = $state(vm.getPathShape());
  let motionAware = $state(vm.getMotionAwarePaths());
  let darkMode = $state(vm.isDarkMode());

  function handleVisibilityChange(): void {
    gridVisible = vm.isGridVisible();
    tkaGlyph = vm.getVisibility("tkaGlyph");
    elementalGlyph = vm.getVisibility("elementalGlyph");
    propElementalGlyph = vm.getVisibility("propElementalGlyph");
    stepNumbers = vm.getVisibility("stepNumbers");
    progressBar = vm.getVisibility("progressBar");
    propsVisibilityEnabled = vm.getVisibility("props");
    wordHeader = vm.getVisibility("wordHeader");
    headerLevel = vm.getVisibility("headerLevel");
    headerLoop = vm.getVisibility("headerLoop");
    headerTurns = vm.getVisibility("headerTurns");
    headerReversals = vm.getVisibility("headerReversals");
    mandala = vm.getVisibility("mandala");
    pathLines =
      vm.getVisibility("leftPathLines") || vm.getVisibility("rightPathLines");
    gridMode = vm.getGridMode();
    pathShape = vm.getPathShape();
    motionAware = vm.getMotionAwarePaths();
    darkMode = vm.isDarkMode();
  }

  // One color-agnostic toggle for both hands' path-line overlays. Per-color
  // Blue/Red chips used to sit here, but they split by color in an otherwise
  // color-agnostic grid; the per-color state keys survive underneath (this
  // chip just sets both). Which SHAPE the paths follow is behavior, not
  // visibility — that lives in PathShapePanel.
  function togglePathLines(): void {
    const next = !pathLines;
    vm.updateSettings({ leftPathLines: next, rightPathLines: next });
  }

  vm.registerObserver(handleVisibilityChange);
  onDestroy(() => vm.unregisterObserver(handleVisibilityChange));

  function toggleGrid(): void {
    vm.setGridMode(gridVisible ? "none" : "8point");
  }

  // One unified list of visibility chips so they render as a single cohesive
  // grid (the panel's native .rt-chip vocabulary). `accent` tints the active
  // fill (prop + path chips echo the blue/red prop colors).
  interface Chip {
    id: string;
    label: string;
    /** The chip presentation's glyph, the canvas menu's icon for the layer. */
    icon: string;
    /** Which layer this tile draws a preview of. */
    preview?:
      | "grid"
      | "props"
      | "paths"
      | "mandala"
      | "tkaGlyph"
      | "element"
      | "stepNumber"
      | "progress"
      | "word";
    accent?: string;
    /** Greyed out but kept in place (no-layout-shift), e.g. a header part
     *  while the header is off. */
    disabled?: () => boolean;
    tone?: "blue" | "red";
    hand?: "left" | "right";
    active: () => boolean;
    toggle: () => void;
  }

  // Left/Right carry their prop identity before and after selection, matching
  // MotionColorChips instead of relying on the active fill alone.
  const propChips: Chip[] = [
    {
      id: "left",
      label: t("viewer_ui_left"),
      icon: "fa-wand-sparkles",
      preview: "props",
      hand: "left",
      accent: "var(--prop-blue, #2196f3)",
      tone: "blue",
      active: () => viewerVis!.leftMotion,
      toggle: () => viewerVis!.toggleLeft(),
    },
    {
      id: "right",
      label: t("viewer_ui_right"),
      icon: "fa-wand-sparkles",
      preview: "props",
      hand: "right",
      accent: "var(--prop-red, #f44336)",
      tone: "red",
      active: () => viewerVis!.rightMotion,
      toggle: () => viewerVis!.toggleRight(),
    },
  ];

  const masterPropsChip: Chip = {
    id: "props",
    label: t("viewer_ui_props"),
    icon: "fa-wand-sparkles",
    preview: "props",
    active: () => propsVisible,
    toggle: () => toggleEffectivePropsVisibility(vm, trailOnlyState),
  };

  // The four layers that live INSIDE the pictograph square, drawn at one shared
  // scale so the props land where they would land on that grid.
  const fieldChips: Chip[] = [
    {
      id: "grid",
      label: t("playback_audit_visual_grid"),
      icon: "fa-table-cells",
      preview: "grid",
      active: () => gridVisible,
      toggle: toggleGrid,
    },
    {
      id: "pathLines",
      label: t("animation_display_hand_paths"),
      icon: "fa-route",
      preview: "paths",
      active: () => pathLines,
      toggle: togglePathLines,
    },
    {
      id: "mandala",
      label: t("share_mandala"),
      icon: "fa-draw-polygon",
      preview: "mandala",
      active: () => mandala,
      toggle: () => vm.toggleVisibility("mandala"),
    },
  ];

  // The four marks drawn at the canvas EDGES. Staging these in the square would
  // misdescribe where they go, so they render as the bare artifact.
  const markChips: Chip[] = [
    {
      id: "tkaGlyph",
      label: t("animation_menu_tka_glyph"),
      icon: "fa-font",
      preview: "tkaGlyph",
      active: () => tkaGlyph,
      toggle: () => vm.toggleVisibility("tkaGlyph"),
    },
    {
      id: "elementalGlyph",
      label: t("animation_menu_hand_tnd"),
      icon: "fa-hand",
      preview: "element",
      active: () => elementalGlyph,
      toggle: () => vm.toggleVisibility("elementalGlyph"),
    },
    {
      id: "propElementalGlyph",
      label: t("viewer_detail_prop_tnd"),
      icon: "fa-fire-flame-curved",
      preview: "element",
      active: () => propElementalGlyph,
      toggle: () => vm.toggleVisibility("propElementalGlyph"),
    },
    {
      id: "stepNumbers",
      label: t("animation_menu_step_numbers"),
      icon: "fa-list-ol",
      preview: "stepNumber",
      active: () => stepNumbers,
      toggle: () => vm.toggleVisibility("stepNumbers"),
    },
    {
      id: "wordHeader",
      label: t("viewer_ui_word"),
      icon: "fa-heading",
      preview: "word",
      active: () => wordHeader,
      toggle: () => vm.toggleVisibility("wordHeader"),
    },
    {
      id: "progressBar",
      label: t("animation_menu_progress_bar"),
      icon: "fa-bars-progress",
      preview: "progress",
      active: () => progressBar,
      toggle: () => vm.toggleVisibility("progressBar"),
    },
  ];

  // The word header's parts, each its own switch (Austen, 2026-11-02: "no
  // option to turn off the level indicator, or the loop indicator, or the
  // reversal indicator"). Labels and icons are the Download video screen's
  // and the card's, so one part reads the same everywhere.
  const headerOff = () => !wordHeader;
  const headerPartChips: Chip[] = [
    {
      id: "headerLevel",
      label: t("share_overlay_level"),
      icon: "fa-signal",
      active: () => headerLevel,
      toggle: () => vm.toggleVisibility("headerLevel"),
      disabled: headerOff,
    },
    {
      id: "headerLoop",
      label: "LOOP",
      icon: "fa-infinity",
      active: () => headerLoop,
      toggle: () => vm.toggleVisibility("headerLoop"),
      disabled: headerOff,
    },
    {
      id: "headerTurns",
      label: t("share_overlay_turns"),
      icon: "fa-rotate",
      active: () => headerTurns,
      toggle: () => vm.toggleVisibility("headerTurns"),
      disabled: headerOff,
    },
    {
      id: "headerReversals",
      label: t("share_overlay_reversals"),
      icon: "fa-rotate-left",
      active: () => headerReversals,
      toggle: () => vm.toggleVisibility("headerReversals"),
      disabled: headerOff,
    },
  ];

  // Among the chips they sit beside Word; beside picture tiles they get a
  // row of their own (2026-11-02: four more tiles took the columns tier's
  // stage height at 1440×900).
  const headerPartsInline = $derived(
    showHeaderParts && asChips && !showPropChips
  );
  const headerPartsRow = $derived(
    showHeaderParts &&
      !headerPartsInline &&
      showSequenceMarks &&
      showWordToggle &&
      !showPropChips
  );

  const chips: Chip[] = $derived([
    ...(showPropChips ? propChips : [masterPropsChip]),
    ...fieldChips,
    ...(showSequenceMarks
      ? markChips
          .filter(
            (chip) =>
              (showWordToggle || chip.id !== "wordHeader") &&
              (showProgressToggle || chip.id !== "progressBar")
          )
          .flatMap((chip) =>
            chip.id === "wordHeader" && headerPartsInline
              ? [chip, ...headerPartChips]
              : [chip]
          )
      : []),
  ]);

  // Fitted to the box's shape by fitDisplayGrid, from the rendered chip's own
  // metrics, so this file never duplicates the host's CSS.
  let shellEl = $state<HTMLElement | null>(null);
  let gridEl = $state<HTMLElement | null>(null);
  // 0 means "not measured" — the CSS ladder applies and nothing is overridden.
  let fitCols = $state(0);
  let fitArt = $state(0);
  let fitTile = $state(0);
  const fitted = $derived(fitCols > 0);
  /** The shortest grid a stretched panel keeps. A shorter panel scrolls
   *  rather than squeezing the grid under the controls that follow it. */
  const MIN_STRETCH_GRID = 136;
  let labelMeasure: CanvasRenderingContext2D | null = null;

  /** The widest label as one line of text, however the grid wraps it now. */
  function widestLabel(grid: HTMLElement): number {
    labelMeasure ??= document.createElement("canvas").getContext("2d");
    if (!labelMeasure) return 0;
    let widest = 0;
    for (const label of grid.querySelectorAll<HTMLElement>(".chip-label")) {
      labelMeasure.font = getComputedStyle(label).font;
      widest = Math.max(
        widest,
        labelMeasure.measureText(label.textContent ?? "").width
      );
    }
    return Math.ceil(widest);
  }

  function measureFit(): void {
    if (!fill || !shellEl || !gridEl) return;
    const width = shellEl.clientWidth;
    // The word highlight switch sits under the grid and keeps its own height.
    const below = Array.from(shellEl.children).reduce(
      (sum, child) =>
        child === gridEl ? sum : sum + (child as HTMLElement).offsetHeight,
      0
    );
    if (stretch && !room) {
      shellEl.style.minHeight = `${below + MIN_STRETCH_GRID}px`;
    }
    const height = shellEl.clientHeight - below;
    const chip = gridEl.firstElementChild as HTMLElement | null;
    if (width <= 0 || height <= 0 || !chip) return;

    const chipStyle = getComputedStyle(chip);
    const padX =
      parseFloat(chipStyle.paddingLeft) +
      parseFloat(chipStyle.paddingRight) +
      parseFloat(chipStyle.borderLeftWidth) +
      parseFloat(chipStyle.borderRightWidth);
    const labelH = Math.max(
      ...Array.from(
        gridEl.children,
        (tile) =>
          (tile.querySelector(".chip-label") as HTMLElement | null)
            ?.offsetHeight ?? 0
      )
    );
    const chromeY =
      parseFloat(chipStyle.paddingTop) +
      parseFloat(chipStyle.paddingBottom) +
      parseFloat(chipStyle.borderTopWidth) +
      parseFloat(chipStyle.borderBottomWidth) +
      (parseFloat(chipStyle.rowGap) || 0) +
      labelH;
    const gridStyle = getComputedStyle(gridEl);
    const gapX = parseFloat(gridStyle.columnGap) || 0;
    const gapY = parseFloat(gridStyle.rowGap) || 0;

    if (room) {
      const label = gridEl.querySelector<HTMLElement>(".chip-label");
      const lineH = label ? parseFloat(getComputedStyle(label).lineHeight) : 0;
      const roomFit = fitDisplayRoom({
        width,
        height,
        padX,
        chromeY: chromeY - labelH + lineH * 2,
        gapX,
        gapY,
        count: chips.length,
      });
      fitCols = roomFit?.cols ?? 0;
      fitArt = roomFit?.art ?? 0;
      fitTile = roomFit?.tile ?? 0;
      return;
    }

    const fit = fitDisplayGrid({
      width,
      height,
      padX,
      chromeY,
      gapX,
      gapY,
      count: chips.length,
      grow,
      minArt: compact ? COMPACT_MIN_ART : undefined,
      // A shared page may end on a short row: it sits centred.
      allowPartialRows: compact || share,
      // Compact chrome is measured from one-line labels; keep them on one.
      minTileWidth: compact ? widestLabel(gridEl) + padX + 2 : undefined,
      groupBoundary: showPropChips || compact ? null : 4,
    });
    fitCols = fit?.cols ?? 0;
    fitArt = fit?.art ?? 0;
    fitTile = fit?.tile ?? 0;
  }

  onMount(() => {
    if (!fill) return;
    measureFit();
    const observer = new ResizeObserver(() => measureFit());
    if (shellEl) observer.observe(shellEl);
    // Changing columns can wrap a label without resizing the outer box.
    // Refit after that wrap so the picture still leaves room for the text.
    gridEl
      ?.querySelectorAll(".chip-label")
      .forEach((label) => observer.observe(label));
    return () => observer.disconnect();
  });

  // The picture size is bound by the row height, and the rows are fractions of
  // a definite box, so re-measuring after a chip count change settles in one
  // pass rather than chasing its own output.
  $effect(() => {
    void chips.length;
    void fill;
    void grow;
    measureFit();
  });

  // The compact layout is written straight to the grid's custom properties
  // rather than through state: fitting it takes two layouts in one pass (draw
  // at the largest picture, see how far the scroller overflows, then shrink),
  // and the second needs the first's result before anything paints.
  const compactMode = $derived(compact && !fill && !showPropChips);
  const hostLaidOut = $derived(
    hostSized && !fill && !compact && !showPropChips
  );
  const chipRow = $derived(asChips && !showPropChips);
  // The same chips as menu items, so MenuItemChipRow draws them; each click
  // still goes through toggleChip and its analytics report.
  const chipItems = $derived<ContextMenuItem[]>(
    chips.map((chip) => ({
      id: chip.id,
      label: chip.label,
      icon: chip.icon,
      checked: chip.active(),
      disabled: chip.disabled?.() ?? false,
      action: () => toggleChip(chip),
    }))
  );

  const headerPartItems = $derived<ContextMenuItem[]>(
    headerPartChips.map((chip) => ({
      id: chip.id,
      label: chip.label,
      icon: chip.icon,
      checked: chip.active(),
      disabled: chip.disabled?.() ?? false,
      action: () => toggleChip(chip),
    }))
  );
  const partsUid = $props.id();

  function scrollerOf(el: HTMLElement): HTMLElement | null {
    for (let node = el.parentElement; node; node = node.parentElement) {
      const { overflowY } = getComputedStyle(node);
      if (overflowY === "auto" || overflowY === "scroll") return node;
    }
    return null;
  }

  function fitCompact(): void {
    if (!compactMode || !shellEl || !gridEl) return;
    const width = shellEl.clientWidth;
    if (width <= 0) return;

    const cols = compactDisplayColumns({
      width,
      count: chips.length,
      gap: parseFloat(getComputedStyle(gridEl).columnGap) || 0,
    });
    gridEl.style.setProperty("--vis-cols", String(cols));
    gridEl.style.setProperty("--compact-art", `${COMPACT_MAX_ART}px`);

    const scroller = scrollerOf(shellEl);
    if (!scroller) return;
    const probeArt =
      (gridEl.querySelector(".art") as HTMLElement | null)?.offsetHeight ??
      COMPACT_MAX_ART;
    const art = compactDisplayArt({
      probeArt,
      rows: Math.ceil(chips.length / cols),
      overflow: scroller.scrollHeight - scroller.clientHeight,
    });
    gridEl.style.setProperty("--compact-art", `${art}px`);
  }

  // Everything from the grid up to its scroller can change size without the
  // scroller's own box moving (a button appearing under the panel pushes the
  // content, not the viewport), so each of them is watched. One frame's
  // notifications are coalesced into one fit.
  $effect(() => {
    if (!compactMode || !shellEl) return;
    fitCompact();
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fitCompact);
    });
    observer.observe(shellEl);
    const scroller = scrollerOf(shellEl);
    for (
      let node: HTMLElement | null = shellEl.parentElement;
      node;
      node = node.parentElement
    ) {
      observer.observe(node);
      if (node === scroller) break;
    }
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  });

  function toggleChip(chip: Chip): void {
    const previous = chip.active();
    chip.toggle();
    reportViewerControlChange(
      onSettingChange,
      "display",
      chip.id,
      previous,
      !previous
    );
  }
</script>

{#if chipRow}
  <MenuItemChipRow items={chipItems} ariaLabel={t("viewer_ui_display")} />
{:else}
  <div
    class="vis-grid-shell"
    class:fill
    class:stretch={fill && (stretch || room || share)}
    class:share={fill && share}
    class:room={fill && room}
    class:dock
    bind:this={shellEl}
  >
    <div
      class:motion-grid={showPropChips}
      class:ten-tiles={showPropChips && chips.length === 10}
      class:fitted
      class:compact={compact && !showPropChips}
      class:rt-tile-grid={hostLaidOut}
      class:host-sized={hostLaidOut}
      class="vis-grid"
      class:dock
      bind:this={gridEl}
      style={fitted
        ? `--vis-cols: ${fitCols}; --vis-cols2: ${fitCols * 2}; --vis-tile: ${fitTile}px; --tile-art: ${fitArt}px;`
        : dock
          ? `--vis-rows: ${Math.ceil(chips.length / 4)};`
          : undefined}
    >
      {#each chips as chip, index (chip.id)}
        <button
          class="rt-chip"
          class:group-row={!showPropChips &&
            !compact &&
            fitted &&
            fitCols < chips.length &&
            index >= 4 &&
            index < 4 + fitCols}
          class:group-inline={!showPropChips &&
            !compact &&
            fitted &&
            fitCols >= chips.length &&
            index === 4}
          type="button"
          aria-pressed={chip.active()}
          disabled={chip.disabled?.() ?? false}
          data-chip={chip.id}
          data-tone={chip.tone}
          style:--rail-accent={chip.accent}
          style:grid-column-start={compact &&
          fitted &&
          index === chips.length - (chips.length % fitCols)
            ? Math.floor((fitCols - (chips.length % fitCols)) / 2) + 1
            : share &&
                fill &&
                fitted &&
                chips.length % fitCols > 0 &&
                index === chips.length - (chips.length % fitCols)
              ? fitCols - (chips.length % fitCols) + 1
              : undefined}
          onclick={() => toggleChip(chip)}
        >
          {#if chip.preview}
            <DisplayTilePreview
              kind={chip.preview}
              hand={chip.hand}
              {gridMode}
              {propType}
              {pathShape}
              {motionAware}
              {darkMode}
              {sequence}
            />
          {/if}
          <span class="chip-label">{chip.label}</span>
        </button>
      {/each}
    </div>
    {#if headerPartsRow}
      <!-- The chip row is the labelled group; this only lays out the label
           beside it. -->
      <div class="header-parts" data-header-parts>
        <span class="header-parts-label" id="{partsUid}-header"
          >{t("viewer_ui_header")}</span
        >
        <MenuItemChipRow
          items={headerPartItems}
          ariaLabelledby="{partsUid}-header"
        />
      </div>
    {/if}
  </div>
{/if}

<style>
  .vis-grid-shell {
    container-type: inline-size;
  }

  /* The Word tile's parts: one row of small chips under the tiles, its dim
     label in the card section's row-label style. */
  .header-parts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: center;
    gap: 0.4rem 0.6rem;
    margin-top: var(--tile-grid-gap, 8px);
    /* Small controls beside a big stage (Austen, 2026-11-01: the 44px
       floor is lowered everywhere; ~32-36px is fine). */
    --min-touch-target: 2rem;
  }

  .header-parts-label {
    color: var(--theme-text-dim);
    font-size: var(--font-size-xs, 0.75rem);
    font-weight: 600;
  }

  /* A header part while the header is off: kept in place, visibly unavailable. */
  .rt-chip:disabled {
    opacity: 0.42;
    cursor: default;
    pointer-events: none;
  }

  /* Given a real height, take all of it. The grid's rows are then fractions of
     a box the content does not set, which is what makes measuring the tile and
     sizing the picture from it settle in one pass. */
  .vis-grid-shell.fill {
    flex: 1 1 0;
    min-height: 0;
    display: flex;
    flex-direction: column;
  }

  /* A box too small to fit (MIN_FIT_ART in display-grid-fit) keeps the
     width-only grid at its own height, across the whole box, and the page
     scrolls. */
  .vis-grid-shell.fill > .vis-grid:not(.fitted) {
    flex: none;
    min-width: 0;
  }

  /* A stretched panel keeps the controls after the grid where they are: a
     grid that cannot fit scrolls inside its own share of the box. */
  .vis-grid-shell.stretch > .vis-grid:not(.fitted) {
    flex: 1 1 0;
    min-height: 0;
    overflow-y: auto;
  }

  /* Four columns as soon as there is room for them, two below that. Eight tiles
     divide evenly either way, so the four square-field layers always occupy
     whole rows and never interleave with the four edge marks — and there is
     never a row of one.

     The picture is square and capped, so widening the panel adds margin around
     each picture rather than stretching it. That is what makes four columns
     right here where two were wrong: two columns across a 830px inspector meant
     400px-wide tiles holding an 80px picture, which is the same dead rail the
     4K rule bans on a page, one level down. */
  .vis-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }

  @container (min-width: 24rem) {
    .vis-grid {
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
    }
  }

  /* Intrinsic Left/Right variants use three columns for nine tiles and five
     for ten, keeping complete rows before a bounded host supplies its fit. */
  .vis-grid.motion-grid:not(.fitted) {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .vis-grid.motion-grid.ten-tiles:not(.fitted) {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  @container (min-width: 36rem) {
    .vis-grid.motion-grid.ten-tiles:not(.fitted) {
      grid-template-columns: repeat(5, minmax(0, 1fr));
    }
  }

  /* A breath between the layers that live in the square and the marks drawn at
     its edges, so the grouping is visible without a heading for each. Skipped
     on the landing variant, where the group boundary falls mid-row. */
  .vis-grid:not(.motion-grid):not(.fitted):not(.compact):not(.host-sized):not(
      .dock
    )
    > :nth-child(n + 5) {
    margin-top: 10px;
  }

  /* The measured layout. Columns and picture size come from the box's shape, so
     every width query below is overridden by the inline custom properties and
     the rows share the height evenly instead of stacking to their content. */
  .vis-grid.fitted {
    flex: 1 1 0;
    min-width: 0;
    min-height: 0;
    grid-template-columns: repeat(var(--vis-cols), var(--vis-tile));
    grid-auto-rows: auto;
    place-content: center;
  }

  /* Square, at the size the fit chose. Stretching the tiles to swallow the box
     is what made a 4K rail carry 390px toggles; the grid sits in the middle of
     whatever room is left instead. */
  .vis-grid.fitted .rt-chip {
    aspect-ratio: 1;
  }

  /* Stretched: the fitted columns and rows share the box, so the slack the
     square tiles would leave around the grid goes into the buttons instead.
     The picture keeps its fitted size, centred in its button. */
  .vis-grid-shell.stretch > .vis-grid.fitted {
    grid-template-columns: repeat(var(--vis-cols), minmax(0, 1fr));
    grid-auto-rows: minmax(0, 1fr);
    place-content: stretch;
  }

  .vis-grid-shell.stretch > .vis-grid.fitted .rt-chip {
    aspect-ratio: auto;
  }

  /* Shared: half-column tracks, each tile spanning two, so a short last row
     can start half a tile in and sit centred (the start is set inline). */
  .vis-grid-shell.share > .vis-grid.fitted {
    grid-template-columns: repeat(var(--vis-cols2), minmax(0, 1fr));
  }

  .vis-grid-shell.share > .vis-grid.fitted > .rt-chip {
    grid-column-end: span 2;
    min-height: 0;
  }

  .vis-grid-shell.share .chip-label {
    font-size: var(--font-size-min, 14px);
  }

  /* A host that never scrolls: a label keeps to the two lines the fit allowed
     for, and the tiles may shrink below the app's button floor. */
  .vis-grid-shell.room .rt-chip {
    min-width: 0;
    min-height: 0;
  }
  .vis-grid-shell.room .chip-label {
    display: -webkit-box;
    overflow: hidden;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  @container (max-width: 30rem) {
    .vis-grid-shell.room .vis-grid.compact .chip-label {
      font-size: var(--font-size-compact, 12px);
    }
  }

  /* Same breath between the two groups, placed on whichever axis the boundary
     actually falls on: a row edge when the grid stacks, the gap between the
     fourth and fifth tile when one row holds all eight. Only the first row of
     the second group carries it, so every row keeps the same height. */
  .vis-grid.fitted > .group-row {
    margin-top: 10px;
  }

  .vis-grid.fitted > .group-inline {
    margin-left: 10px;
  }

  /* Picture over label at every width — the picture is the control. No
     min-height and no fixed tile height: the tile is exactly its picture plus
     its label plus padding, so nothing has slack to rattle around in and
     nothing is squeezed. `--tile-art` caps the picture; the tile itself takes
     whatever width the column gives it. */
  .vis-grid .rt-chip {
    flex-direction: column;
    justify-content: center;
    gap: 7px;
    height: auto;
    padding: 12px 10px;
  }

  /* The width-only ladder. It is the whole story where the host gives no
     height, and is skipped entirely once the measured fit sets --tile-art on
     the grid — a cap declared on the chip would win over the inherited one. */
  .vis-grid:not(.fitted):not(.compact):not(.host-sized) .rt-chip {
    --tile-art: 6rem;
  }

  /* The cap is set from the widths that actually occur, not from a round
     number: the viewer sidebar is 39.4rem, so a 46rem step never fired there
     and left a 5rem picture inside a 9.5rem tile. Above the four-column seam
     the picture takes 7rem, which spends the tile on the picture instead of on
     padding, and below it the column itself is the binding constraint. */
  @container (min-width: 24rem) {
    .vis-grid:not(.fitted):not(.compact):not(.host-sized) .rt-chip {
      --tile-art: 7rem;
    }
  }

  /* The 3840 inspector again: 195px tiles were still carrying a 7rem picture. */
  @container (min-width: 46rem) {
    .vis-grid:not(.fitted):not(.compact):not(.host-sized) .rt-chip {
      --tile-art: 8.5rem;
    }
  }

  /* Host-sized: the shared .rt-tile-grid owns columns, gap and picture size.
     These restate it over the panel's own grid and padding, which are more
     specific than the shared rules. */
  .vis-grid.host-sized {
    display: flex;
    gap: var(--tile-grid-gap, 8px);
  }

  .vis-grid.host-sized .rt-chip {
    padding: 10px 6px;
  }

  .vis-grid.host-sized .chip-label {
    font-size: var(--font-size-xs, 0.75rem);
  }

  /* The compact layout. Short tiles, picture over label, in as few rows as the
     width allows. The column count and the picture cap are set by fitCompact
     from the scroller the panel sits in; the values here only hold until it
     has run, and where the host has no scroller they are the whole story. The
     columns stay 1fr, so a wider host spreads the tiles instead of stretching
     the pictures (the picture is capped, square, and centred in its tile). */
  .vis-grid.compact:not(.fitted) {
    grid-template-columns: repeat(var(--vis-cols, 5), minmax(0, 1fr));
    gap: 6px;
  }

  .vis-grid.compact .rt-chip {
    gap: 3px;
    padding: 3px;
  }
  .vis-grid.compact:not(.fitted) .rt-chip {
    --tile-art: var(--compact-art, 4rem);
  }

  .vis-grid.compact .chip-label {
    font-size: var(--font-size-sm, 0.875rem);
    text-wrap: balance;
  }

  /* The picture carries recognition; the label names it. Dimming the inactive
     tile's picture rather than swapping it keeps the preview honest in both
     states — same as the prop-type tiles. */
  .vis-grid .rt-chip:not([aria-pressed="true"]) :global(.art) {
    opacity: 0.4;
  }

  /* 0.8em came to 9.6px in the tunnel tray and the desktop panel; the
     small-label floor is 12px. */
  .vis-grid .chip-label {
    font-size: max(var(--font-size-compact, 12px), 0.8em);
    line-height: 1.1;
    text-align: center;
  }

  /* Phone dock, about 336 x 200-300px. Eight half-columns so a tile spans
     two and a short last row can start half a tile in and sit centred
     (4+4+3 starts at track 2, a single tile at track 4). The rows share the
     body: (height - gaps) / rows, capped at 76px, the grid centred when
     capped. That is about 67px rows at a 215px body and 76px at 245 and
     310. A host with fewer rows to fill raises the cap (--vis-row-max). The
     picture takes what the label leaves, kept square. */
  .vis-grid-shell.dock {
    container-type: size;
    flex: 1 1 0;
    min-height: 0;
  }
  .vis-grid-shell.dock > .vis-grid.dock:not(.fitted) {
    height: 100%;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    grid-auto-rows: min(
      var(--vis-row-max, 76px),
      calc((100cqh - (var(--vis-rows, 3) - 1) * 4px) / var(--vis-rows, 3))
    );
    align-content: center;
    gap: 4px;
  }
  .vis-grid.dock > .rt-chip {
    grid-column: span 2;
    min-width: 0;
    min-height: 0;
    padding: 3px 2px;
    gap: 2px;
    overflow: hidden;
  }
  .vis-grid.dock > .rt-chip:nth-child(4n + 1):nth-last-child(3) {
    grid-column: 2 / span 2;
  }
  .vis-grid.dock > .rt-chip:nth-child(4n + 1):nth-last-child(2) {
    grid-column: 3 / span 2;
  }
  .vis-grid.dock > .rt-chip:nth-child(4n + 1):nth-last-child(1) {
    grid-column: 4 / span 2;
  }
  /* A dock beside the player is as tall as it is (a tablet), not the strip
     under it: two wide tiles a row share that height. */
  @container (min-height: 22rem) {
    .vis-grid-shell.dock > .vis-grid.dock:not(.fitted) {
      grid-auto-rows: calc(
        (100cqh - (var(--vis-rows, 3) * 2 - 1) * 4px) / (var(--vis-rows, 3) * 2)
      );
    }
    .vis-grid.dock > .rt-chip:nth-child(n):nth-last-child(n) {
      grid-column: span 4;
    }
  }
  .vis-grid.dock .rt-chip :global(.art) {
    flex: 1 1 0;
    min-height: 0;
    width: auto;
    max-width: 100%;
  }
  .vis-grid.dock .chip-label {
    flex: none;
    max-width: 100%;
    font-size: var(--font-size-compact, 12px);
    overflow-wrap: anywhere;
  }
  /* On and off at this size: the off tile's picture is already dimmed; its
     name dims with it, and the on tile's accent border is drawn at full
     strength so the tint reads as a state, not a hover. */
  .vis-grid.dock .rt-chip:not([aria-pressed="true"]) .chip-label {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.6));
  }
  .vis-grid.dock .rt-chip[aria-pressed="true"] {
    border-color: color-mix(in srgb, var(--rail-accent) 85%, transparent);
  }

  .vis-grid .rt-chip[data-tone]:not([aria-pressed="true"]) {
    border-color: color-mix(in srgb, var(--rail-accent) 28%, transparent);
    color: color-mix(in srgb, var(--rail-accent) 72%, var(--theme-text, #fff));
  }
</style>
