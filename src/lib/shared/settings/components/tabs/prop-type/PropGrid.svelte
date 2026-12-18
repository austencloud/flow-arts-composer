<!--
  BentoPropGrid.svelte - Family-first prop selection grid

  Base props render under the picker section headers. Families with several
  builds drill one level down: tapping Club replaces the grid with Club /
  Classic Club / Torch at full tile size behind a back bar, so those choices
  never scatter across sections and never shrink into a popover.

  Variants:
  - "panel" (default): has border/background for standalone use (e.g. Settings tab)
  - "inline": no border/background, used inside drawers that already provide a container
  - flat: drop the section labels and pack every prop into one dense auto-fill
    grid. For tight contexts (the mobile dock) where maximizing visible count
    beats grouping.
-->
<script lang="ts">
  import { actionIconClass } from "#lib/shared/ui/icons/action-icons.js";
  import LinkChip from "#lib/shared/ui/components/LinkChip.svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    PROP_PICKER_SECTIONS,
    getAllVariations,
    getBasePropType,
    hasBigVariant,
    isBigVariant,
    toggleBigVariant,
    getFamilyTileDisplayProp,
    isPropActive,
    isSameProp,
  } from "#lib/shared/pictograph/prop/domain/prop-type-display-registry.js";
  import { tick } from "svelte";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { growFade } from "#lib/shared/transitions/motion.js";
  import PropGridButton from "./PropGridButton.svelte";
  import {
    FILL_MAX_TILE,
    balancedCount,
    centeredOrphan,
    sectionFillLayout,
  } from "./section-fill-layout";
  import { drillFillLayout } from "./drill-fill-layout";
  import type { CompositionRecipe } from "#lib/shared/pictograph/prop/domain/prop-composition-recipes.js";
  import PropChiralityRow from "./PropChiralityRow.svelte";
  import BuugengPairsExplainer from "./BuugengPairsExplainer.svelte";
  import BuugengStyleRow, {
    BUUGENG_STYLE_LABEL_KEYS,
  } from "./BuugengStyleRow.svelte";
  import BuugengPairPreview from "./BuugengPairPreview.svelte";
  import PropSizeRow from "./PropSizeRow.svelte";
  import TriadBuildRow, {
    TRIAD_BUILD_LABEL_KEYS,
  } from "./TriadBuildRow.svelte";
  import SettingsDrillRow from "#lib/shared/ui/components/settings-drill/SettingsDrillRow.svelte";
  import { buugengPairFor } from "./buugeng-pair";
  import { buugengPairWords } from "./buugeng-pair-words";
  import { resolveViewerCustomColorPair } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";
  import FanStyleOptionsCore from "./FanStyleOptionsCore.svelte";
  import {
    fanBuildPreviewOptions,
    isFanPropType,
    normalizeFanAppearance,
  } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
  import type {
    FanAppearance,
    FanBuild,
  } from "#lib/shared/pictograph/prop/domain/fan-appearance.js";
  import type { PropChiralitySeam } from "./prop-chirality-seam";
  import { isBuugengFamilyProp } from "#lib/shared/pictograph/prop/domain/enums/prop-classification.js";
  import { localizedPropName } from "./localized-prop-name";
  import type { Snippet } from "svelte";
  import type { ViewerCustomColorPair } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";
  import {
    TRIANGLE_GRIP_OPTIONS,
    isTrianglePropType,
    normalizeTriangleGrip,
    type TriangleGrip,
  } from "#lib/shared/pictograph/prop/domain/triangle-appearance.js";
  import {
    isStyledBuugengPropType,
    normalizeBuugengStyle,
    type BuugengStyle,
  } from "#lib/shared/pictograph/prop/domain/buugeng-appearance.js";
  import {
    isBuiltTriadPropType,
    normalizeTriadBuild,
    type TriadBuild,
  } from "#lib/shared/pictograph/prop/domain/triad-build.js";

  let {
    selectedPropType,
    alsoSelectedPropType = null,
    previewHand,
    color = "blue",
    title,
    onSelect,
    variant = "panel",
    flat = false,
    tileDensity = "compact",
    layout = "grid",
    heading,
    actions,
    lead,
    scrollMode = "internal",
    fill = false,
    minTileSize = 52,
    fitRoom = false,
    wholeNames = false,
    leadInline = false,
    stylesAfter = false,
    sizeInBar = false,
    leadEnd,
    leadHeaded = false,
    drillEnd,
    includeBareHands = false,
    chirality,
    allowedProps,
    accessMode = "standard",
    fluidSections = false,
    showAppearance = true,
    fanAppearance,
    onFanAppearanceChange,
    isUnlocked = () => true,
    recipeOverrides,
    colors,
    triangleGrip,
    onTriangleGripChange,
    buugengStyle,
    onBuugengStyleChange,
    triadBuild,
    onTriadBuildChange,
    isActive = true,
    onDrillChange,
    onChoiceDone,
  } = $props<{
    selectedPropType: PropType | null;
    /** A second lit tile, for a pair whose hands hold different props. */
    alsoSelectedPropType?: PropType | null;
    /**
     * The hand a Both / Left / Right choice above the grid names. Every tile
     * then draws one prop in that hand's colour; unset draws the pair.
     */
    previewHand?: "left" | "right";
    color?: "blue" | "red" | (string & {});
    title?: string;
    onSelect: (propType: PropType) => void;
    /**
     * A pick that leaves nothing more to choose here: no size, grip, style or
     * fan build page follows it. A host that closes on a pick listens to this
     * instead of onSelect, which also fires for a pick that opens such a page.
     */
    onChoiceDone?: (propType: PropType) => void;
    variant?: "panel" | "inline";
    /**
     * Flat mode: drop the section labels and pack every prop into one dense
     * auto-fill grid. For tight contexts (the viewer's props pill on any
     * screen, the mobile dock) where every prop on screen without a
     * scrollbar beats grouping.
     */
    flat?: boolean;
    /** Inspector keeps small artwork and readable labels in a scrolling grid. */
    tileDensity?: "compact" | "comfortable" | "inspector";
    /** A bounded, sideways-scrolling catalogue beneath a compact toolbar. */
    layout?: "grid" | "rail";
    heading?: Snippet;
    actions?: Snippet;
    /**
     * Content of the top-level grid screen above its tiles (the primary prop
     * colours). A drill swaps it out with the tiles as one screen, and a
     * bounded grid leaves it room.
     */
    lead?: Snippet;
    /**
     * Drawers own a bounded internal scroller. Embedded inspectors already
     * scroll the whole tab, so their picker contributes its natural height and
     * lets that host remain the only vertical scroll owner.
     */
    scrollMode?: "internal" | "host";
    /**
     * The host bounds the internal scroller to a definite height (the Change
     * Prop drawer, the phone sheet, the wide sidebar, the Props page side by
     * side). A drilled view then claims that whole height and sizes its
     * tiles to share it, and so do the flat and sectioned grids. Only a host
     * with a definite height may opt in: in an auto-height host the
     * measurement would feed back into the content it measures.
     */
    fill?: boolean;
    /** Host readability floor for the measured flat grid. */
    minTileSize?: number;
    /**
     * A bounded host that never scrolls (the guide). Every prop shares the box
     * however small that makes the tiles, the rail stops being a carousel, and
     * a tile too narrow for its name keeps it for screen readers only. Needs
     * `fill`.
     */
    fitRoom?: boolean;
    /**
     * The flat fill grid never cuts or drops a name: names wrap at their
     * spaces onto two lines at 12 px, and the column count drops until the
     * widest single word fits a tile. Needs `flat` and `fill`.
     */
    wholeNames?: boolean;
    /** The lead and the Styles button share one row (a short sheet). */
    leadInline?: boolean;
    /**
     * The Styles button goes under the tiles, outside the bounded grid, so a
     * paged host (the phone edit view) keeps every tile on its first page
     * and the button on the next.
     */
    stylesAfter?: boolean;
    /**
     * The fan's look puts Standard / Big in its title row, so a paged host
     * (the phone edit view) has room for its first row of looks on page 1.
     */
    sizeInBar?: boolean;
    /** Rendered after the Styles button in the lead row (a folded header). */
    leadEnd?: Snippet;
    /**
     * The host's header is folded into the lead row: Colors and Styles turn
     * into 44 px buttons beside it, so a short sheet's tiles get the room.
     */
    leadHeaded?: boolean;
    /**
     * Rendered at the end of a styles or details page's back bar: a folded
     * header's close button, so that page needs no header above it.
     */
    drillEnd?: Snippet;
    /** Adds the scene-only no-prop choice using the same canonical card. */
    includeBareHands?: boolean;
    /**
     * Buugeng chirality seam. Absent means the picker renders no chirality
     * row, so hosts that should never expose it (the deck releaser renders
     * canonical print cards) are unaffected by omission rather than by an
     * opt-out. `hands` names the hands this picker governs: one for a
     * per-hand picker, both for a picker that sets the pair — chirality is
     * never shared between hands the way prop type is.
     */
    chirality?: PropChiralitySeam;
    /** Optional host-owned capability filter. The canonical registry still
     *  owns labels, ordering, active-state, and access rules. */
    allowedProps?: readonly PropType[];
    /** Educational instruments may select play-earned props directly and
     *  include Poi. */
    accessMode?: "standard" | "educational";
    /** Let a roomy host use all available width for each family row. */
    fluidSections?: boolean;
    /** Show build, grip and other appearance controls beyond the style tiles. */
    showAppearance?: boolean;
    fanAppearance: FanAppearance;
    onFanAppearanceChange: (appearance: FanAppearance) => void;
    isUnlocked?: (prop: PropType) => boolean;
    recipeOverrides?: Partial<Record<PropType, CompositionRecipe>>;
    colors?: ViewerCustomColorPair | null;
    triangleGrip?: TriangleGrip;
    onTriangleGripChange?: (grip: TriangleGrip) => void;
    /** The buugeng's blade style; a look like the grip, never notation. */
    buugengStyle?: BuugengStyle;
    /** Absent hides the Style row (a host that cannot store the look). */
    onBuugengStyleChange?: (style: BuugengStyle) => void;
    /** The triad's physical build; a look like the fan build, never notation. */
    triadBuild?: TriadBuild;
    /** Absent hides the Build row (a host that cannot store the look). */
    onTriadBuildChange?: (build: TriadBuild) => void;
    /** A sheet can reset this transient route when it closes. */
    isActive?: boolean;
    /** Lets a sheet temporarily reclaim root-only control space while drilled. */
    onDrillChange?: (drilled: boolean) => void;
  }>();

  const displayTitle = $derived(title ?? t("settings_props_select_prop"));

  const allowedPropSet = $derived(
    allowedProps ? new Set<PropType>(allowedProps) : null
  );

  const pickerSections = $derived([
    ...PROP_PICKER_SECTIONS.map((section) => ({
      ...section,
      label: pickerSectionLabel(section.label),
    })),
    ...(includeBareHands
      ? [{ label: t("settings_prop_section_scene"), props: [PropType.HAND] }]
      : []),
  ]);

  function pickerSectionLabel(label: string): string {
    switch (label) {
      case "Standard":
        return t("settings_prop_section_standard");
      case "Big":
        return t("settings_prop_section_big");
      case "Novelty":
        return t("settings_prop_section_novelty");
      default:
        return label;
    }
  }

  function canShowProp(prop: PropType): boolean {
    if (prop === PropType.HAND && includeBareHands) return true;
    if (allowedPropSet && !allowedPropSet.has(prop)) return false;
    return isPropActive(prop);
  }

  const selectableProps = $derived(
    pickerSections
      .flatMap((section) => section.props)
      .filter((prop) => canShowProp(prop))
  );
  const selectablePropSet = $derived(new Set(selectableProps));

  // Preserve the curated base-prop ordering while letting each base own its
  // variants. A family stays in the section where its base was authored, so a
  // Big Chicken entry cannot move the Chicken family out of Novelty. The
  // chooser then gets only variants that the curated picker actually allows,
  // so internal-only Staff builds stay internal.
  const sections = $derived.by(() => {
    const seen = new Set<PropType>();
    return pickerSections
      .map((section) => {
        const bases: PropType[] = [];
        for (const prop of section.props) {
          if (!canShowProp(prop)) continue;
          const base = getBasePropType(prop);
          if (prop !== base) continue;
          if (seen.has(base)) continue;
          seen.add(base);
          bases.push(base);
        }
        return {
          label: section.label,
          bases,
          columns: balancedColumns(bases.length),
          orphans: tierOrphans(bases.length),
        };
      })
      .filter((section) => section.bases.length > 0);
  });

  // The column count a section uses at each width tier: as many as the tier
  // allows, less any that would only leave a short last row. Ten props at an
  // eight-column tier sit five and five, not eight and a stray two.
  const COLUMN_TIERS = [2, 3, 4, 6, 8, 10, 12] as const;
  function balancedColumns(count: number): string {
    return COLUMN_TIERS.map(
      (max) => `--c${max}: ${balancedCount(count, max)}`
    ).join("; ");
  }

  // The tiles that start a short last row at some tier, each with the doubled
  // track it starts on there (--orphan-c2 ... --orphan-c12), so an unbounded
  // grid centres that row at whichever tier its container reaches.
  function tierOrphans(count: number): Map<number, string> {
    const starts = new Map<number, string[]>();
    for (const max of COLUMN_TIERS) {
      const orphan = centeredOrphan(count, balancedCount(count, max));
      if (orphan === null) continue;
      const decls = starts.get(orphan.index) ?? [];
      decls.push(`--orphan-c${max}: ${orphan.start}`);
      starts.set(orphan.index, decls);
    }
    return new Map(
      [...starts].map(([index, decls]) => [index, decls.join("; ")])
    );
  }

  // A bounded grid's short last row starts at one doubled track, inline.
  const columnStart = (start: number) => `grid-column-start: ${start}`;

  const allBases = $derived(sections.flatMap((section) => section.bases));
  // The flat grid drops the section labels from sight; each still names its
  // section for a screen reader, before the section's first tile.
  const sectionStarts = $derived(
    new Map(
      sections
        .filter((section) => section.bases.length > 0)
        .map((section) => [section.bases[0]!, section.label] as const)
    )
  );
  const selectedBase = $derived(
    selectedPropType === null ? null : getBasePropType(selectedPropType)
  );

  const alsoSelectedBase = $derived(
    alsoSelectedPropType === null ? null : getBasePropType(alsoSelectedPropType)
  );

  function familyChoices(base: PropType): PropType[] {
    return getAllVariations(base).filter(
      (prop) => selectablePropSet.has(prop) && !isBigVariant(prop)
    );
  }

  function familyCount(base: PropType): number | undefined {
    const count = familyChoices(base).length;
    return count > 1 ? count : undefined;
  }

  function familyDisplayProp(base: PropType): PropType {
    if (selectedPropType === null) return base;
    return getFamilyTileDisplayProp(base, selectedPropType);
  }

  // One picker, one level down. A family tile or the fan look chip swaps the
  // grid for that choice's tiles at the grid's own tile size behind a back
  // bar. `null` is the all-props grid. Picking stays one level down so the
  // styles can be compared against the live preview; Back or Escape returns.
  // `fromChip` marks a screen opened from a toolbar button instead of a tile
  // (the fan look chip, the Styles button), so Back returns focus there.
  type RootDrill =
    | { kind: "family"; base: PropType; fromChip?: boolean }
    | { kind: "fan-look"; prop: PropType; fromChip?: boolean }
    | { kind: "details"; prop: PropType };
  // One level below the screen that opened it: the buugeng pairs explainer,
  // and on the rail the Style and Build screens a details box opens. Back
  // returns to that screen, not to the grid.
  type SubDrill = {
    kind: "pairs" | "buugeng-style" | "triad-build";
    prop: PropType;
    from: RootDrill;
  };
  type Drill = RootDrill | SubDrill;
  function isSubDrill(value: Drill | null): value is SubDrill {
    return (
      value?.kind === "pairs" ||
      value?.kind === "buugeng-style" ||
      value?.kind === "triad-build"
    );
  }
  let drill = $state<Drill | null>(null);
  // Back out of the pairs screen steps the other way, like back to the grid.
  let drillReturning = $state(false);
  let rootEl = $state<HTMLDivElement | null>(null);

  $effect(() => {
    if (!isActive && drill !== null) drill = null;
  });

  $effect(() => onDrillChange?.(drill !== null));

  const drillKey = $derived(
    drill === null
      ? "all"
      : drill.kind === "family"
        ? `family:${drill.base}`
        : drill.kind === "fan-look"
          ? "fan-look"
          : isSubDrill(drill)
            ? `${drill.kind}:${drill.prop}`
            : `details:${drill.prop}`
  );
  const drillTitle = $derived(
    drill === null
      ? ""
      : drill.kind === "family"
        ? t("settings_prop_styles", {
            prop: localizedPropName(drill.base),
          })
        : drill.kind === "fan-look"
          ? t("settings_fan_look")
          : drill.kind === "pairs"
            ? t("settings_buugeng_pairs_title")
            : drill.kind === "buugeng-style"
              ? t("settings_buugeng_style")
              : drill.kind === "triad-build"
                ? t("settings_fan_build")
                : t("settings_prop_details", {
                    prop: localizedPropName(drill.prop),
                  })
  );

  async function openDrill(next: Drill, returning = false): Promise<void> {
    drillReturning = returning;
    drill = next;
    await tick();
    rootEl?.querySelector<HTMLElement>(".drill-back")?.focus();
  }

  function openSub(kind: SubDrill["kind"], prop: PropType): void {
    if (drill === null || isSubDrill(drill)) return;
    void openDrill({ kind, prop, from: drill });
  }

  function openPairs(prop: PropType): void {
    openSub("pairs", prop);
  }

  async function closeDrill(): Promise<void> {
    if (isSubDrill(drill)) {
      const kind = drill.kind;
      await openDrill(drill.from, true);
      // The box that opened it on the rail, or the pair row's chip elsewhere.
      (
        rootEl?.querySelector<HTMLElement>(`[data-detail-box="${kind}"]`) ??
        rootEl?.querySelector<HTMLElement>(".chirality-heading button")
      )?.focus();
      return;
    }
    drillReturning = true;
    const previous = drill;
    drill = null;
    await tick();
    const rootSelector = (prop: PropType): string => {
      const base = getBasePropType(prop);
      return familyCount(base)
        ? `[data-family-tile="${base}"]`
        : `[data-prop-tile="${base}"]`;
    };
    const selector =
      previous?.kind === "family"
        ? previous.fromChip
          ? '[data-testid="prop-styles-chip"]'
          : `[data-family-tile="${previous.base}"]`
        : previous?.kind === "fan-look"
          ? previous.fromChip
            ? '[data-testid="fan-look-chip"]'
            : rootSelector(previous.prop)
          : previous
            ? rootSelector(previous.prop)
            : null;
    if (!selector) return;
    (
      rootEl?.querySelector<HTMLElement>(selector) ??
      (previous?.kind === "family"
        ? rootEl?.querySelector<HTMLElement>(
            `[data-family-tile="${previous.base}"]`
          )
        : null)
    )?.focus();
  }

  // How much room the drilled view may claim in a `fill` host: a zero-width
  // float with `height: 100%` reports the scroller's inner height, minus
  // nothing the content contributes, so the drilled view can be exactly
  // that tall. The probe only exists when the host opted in.
  let probeEl = $state<HTMLDivElement | null>(null);
  let tilesEl = $state<HTMLDivElement | null>(null);
  let fillHeight = $state(0);
  let leadEl = $state<HTMLDivElement | null>(null);
  let leadHeight = $state(0);
  let tilesBox = $state({ width: 0, height: 0 });

  $effect(() => {
    // A host that stops bounding the grid (the Props page stacking its
    // cards) takes the probe away; the last height must not linger.
    if (!probeEl) {
      fillHeight = 0;
      return;
    }
    const probe = probeEl;
    // Floored, not offsetHeight: the scroller's height is often fractional,
    // and rounding it up overflows the content by a fraction of a pixel,
    // which pins an empty scrollbar beside the filled grid.
    const measure = () =>
      (fillHeight = Math.floor(probe.getBoundingClientRect().height));
    const observer = new ResizeObserver(measure);
    observer.observe(probe);
    measure();
    return () => observer.disconnect();
  });

  // The lead shares the grid screen, so a bounded grid fills what is left.
  // Its height outlives the screen: the grid returning from a drill starts
  // at the right size instead of overflowing for a frame.
  $effect(() => {
    if (!leadEl) return;
    const el = leadEl;
    // Rounded up, the mirror of the probe's floor, so the pair never
    // overflows the scroller by a fraction of a pixel.
    const measure = () =>
      (leadHeight = Math.ceil(el.getBoundingClientRect().height));
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    measure();
    return () => observer.disconnect();
  });
  const gridFillHeight = $derived(
    (lead || layout !== "rail") && fillHeight > 0
      ? Math.max(0, fillHeight - leadHeight)
      : fillHeight
  );

  $effect(() => {
    if (!tilesEl) return;
    const tiles = tilesEl;
    const measure = () =>
      (tilesBox = { width: tiles.clientWidth, height: tiles.clientHeight });
    const observer = new ResizeObserver(measure);
    observer.observe(tiles);
    measure();
    return () => observer.disconnect();
  });

  // The flat grid's own width in a `fill` host, for the same reason as the
  // drilled tiles: its height is the scroller's, its width is its own.
  let flatEl = $state<HTMLDivElement | null>(null);
  let flatWidth = $state(0);
  let railDragging = $state(false);
  let railPointer: {
    id: number;
    x: number;
    scrollLeft: number;
    dragging: boolean;
  } | null = null;
  let suppressRailClick = false;

  function handleRailPointerDown(event: PointerEvent) {
    if (
      layout !== "rail" ||
      event.pointerType !== "mouse" ||
      event.button !== 0
    )
      return;
    const rail = event.currentTarget as HTMLDivElement;
    if (rail.scrollWidth <= rail.clientWidth) return;
    railPointer = {
      id: event.pointerId,
      x: event.clientX,
      scrollLeft: rail.scrollLeft,
      dragging: false,
    };
  }

  function handleRailPointerMove(event: PointerEvent) {
    if (!railPointer || event.pointerId !== railPointer.id) return;
    const distance = event.clientX - railPointer.x;
    if (!railPointer.dragging && Math.abs(distance) < 6) return;
    const rail = event.currentTarget as HTMLDivElement;
    if (!railPointer.dragging) {
      railPointer.dragging = true;
      railDragging = true;
      rail.setPointerCapture(event.pointerId);
    }
    rail.scrollLeft = railPointer.scrollLeft - distance;
    event.preventDefault();
  }

  function endRailPointer(event: PointerEvent) {
    if (!railPointer || event.pointerId !== railPointer.id) return;
    if (railPointer.dragging) {
      suppressRailClick = true;
      // The click generated by pointerup is synchronous. A later intentional
      // click must still select a card if the browser omits that drag click.
      setTimeout(() => (suppressRailClick = false), 0);
    }
    railPointer = null;
    railDragging = false;
  }

  function handleRailClick(event: MouseEvent) {
    if (!suppressRailClick) return;
    suppressRailClick = false;
    event.preventDefault();
    event.stopPropagation();
  }

  $effect(() => {
    if (!flatEl) return;
    const grid = flatEl;
    const measure = () => (flatWidth = grid.clientWidth);
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    measure();
    return () => observer.disconnect();
  });

  const flatGap = $derived(fitRoom ? 4 : 8);
  // Below this a prop's name would wrap or clip, so the picture speaks alone.
  const NAMED_TILE_WIDTH = 60;

  // The widest single word among the names on the page, as drawn at 12 px:
  // a whole-names grid never makes a tile narrower than this word.
  let wordProbeEl = $state<HTMLDivElement | null>(null);
  const flatWords = $derived(
    wholeNames
      ? [
          ...new Set(
            allBases.flatMap((base) =>
              localizedPropName(base).split(/\s+/).filter(Boolean)
            )
          ),
        ]
      : []
  );
  let widestWord = $state(0);
  $effect(() => {
    void flatWords;
    if (!wordProbeEl) {
      widestWord = 0;
      return;
    }
    let widest = 0;
    for (const word of wordProbeEl.children) {
      widest = Math.max(widest, word.getBoundingClientRect().width);
    }
    // No layout engine (unit tests): about 0.6 em a letter at 12 px bold.
    widestWord =
      widest > 0
        ? Math.ceil(widest)
        : Math.max(0, ...flatWords.map((word) => word.length)) * 7;
  });
  // Two 12 px name lines, the tile's padding and the picture's gap.
  const NAME_ROOM = 40;
  // The tile's side padding and border around its name box, with a pixel
  // to spare for subpixel text.
  const NAME_INSET = 10;

  /**
   * Tile grid for the flat picker in a bounded host: the column count that
   * makes the largest tile once the rows must share the height, so the grid
   * fills its page instead of huddling in the top third of it. Tiles sit on
   * doubled tracks, as the drilled ones do, so a short last row can start one
   * track in and centre itself. Null means the host is not bounded, a family
   * is drilled open, or the host is too short, and the dense grid stands.
   */
  const flatLayout = $derived.by(() => {
    if (!flat || drill !== null) return null;
    const n = allBases.length;
    const width = flatWidth;
    const height = gridFillHeight;
    if (n === 0 || width === 0 || height === 0) return null;
    let best: {
      cols: number;
      colWidth: number;
      rowHeight: number;
      size: number;
    } | null = null;
    const maxCols = Math.min(n, fitRoom ? 16 : 10);
    if (wholeNames) {
      // The picture is what the row leaves above two name lines; a column
      // too narrow for the widest word is never a choice while one fits.
      const columnFor = (cols: number) =>
        Math.min((width - flatGap * (cols - 1)) / cols, FILL_MAX_TILE);
      let fewest = 2;
      while (fewest > 1 && columnFor(fewest) - NAME_INSET < widestWord)
        fewest -= 1;
      for (let cols = 1; cols <= maxCols; cols += 1) {
        const colWidth = columnFor(cols);
        if (cols > fewest && colWidth - NAME_INSET < widestWord) break;
        const rows = Math.ceil(n / cols);
        const rowHeight = Math.min(
          (height - flatGap * (rows - 1)) / rows,
          colWidth * 0.85 + NAME_ROOM
        );
        const size = Math.min(colWidth, rowHeight - NAME_ROOM);
        if (best === null || size > best.size + 0.5) {
          best = { cols, colWidth, rowHeight, size };
        }
      }
    }
    for (
      let cols = 2;
      !wholeNames && cols <= maxCols;
      cols += 1
    ) {
      const rows = Math.ceil(n / cols);
      const colWidth = Math.min(
        (width - flatGap * (cols - 1)) / cols,
        FILL_MAX_TILE
      );
      const rowHeight = Math.min(
        (height - flatGap * (rows - 1)) / rows,
        colWidth * 1.15
      );
      // A tile with no name to fit is its picture: squat tiles hold a bigger
      // one than the tall ones a named tile wants.
      const size = Math.min(colWidth, fitRoom ? rowHeight : rowHeight / 1.15);
      if (best === null || size > best.size + 0.5) {
        best = { cols, colWidth, rowHeight, size };
      }
    }
    if (best === null) return null;
    if (!fitRoom && !wholeNames && best.size < minTileSize) return null;
    const orphans = n % best.cols;
    return {
      cols: best.cols,
      nameless: !wholeNames && best.colWidth < NAMED_TILE_WIDTH,
      halfTrack: Math.floor((best.colWidth - flatGap) / 2),
      rowHeight: Math.floor(best.rowHeight),
      orphanIndex: orphans === 0 ? -1 : n - orphans,
      orphanStart: best.cols - orphans + 1,
    };
  });

  const drillGap = $derived(fitRoom ? 4 : 10);
  /** A family's styles, each once, wearing the picked size. */
  type FamilyTile = { style: PropType; prop: PropType };
  const familyTiles = $derived.by((): FamilyTile[] => {
    if (drill?.kind !== "family") return [];
    return familyChoices(drill.base).map((style) => ({
      style,
      prop: sizedStyle(style),
    }));
  });

  // The picked style when it belongs to the open family. The family's page
  // carries that style's settings above its tiles, so a pick stays there.
  const familyMember = $derived(
    drill?.kind === "family" &&
      selectedPropType !== null &&
      getBasePropType(selectedPropType) === drill.base
      ? selectedPropType
      : null
  );
  // The tiles wear the picked size, so they preview it and a pick keeps it.
  function sizedStyle(style: PropType): PropType {
    if (familyMember === null || !isBigVariant(familyMember)) return style;
    const big = toggleBigVariant(style);
    return big !== style && selectablePropSet.has(big) ? big : style;
  }
  const drillTileCount = $derived(familyTiles.length);
  const drillOrphans = $derived(tierOrphans(drillTileCount));
  /**
   * Tile grid for a drilled family in a bounded host (see drill-fill-layout):
   * the column count that shows the largest art once rows share the height.
   * The tiles sit on a doubled track grid (two tracks each) so a short last
   * row can start one track in and centre itself. Null means the host is not
   * bounded and the tiles keep their ordinary size.
   */
  const drillLayout = $derived(
    fillHeight === 0
      ? null
      : drillFillLayout(
          drillTileCount,
          tilesBox.width,
          tilesBox.height,
          drillGap
        )
  );

  // The sectioned grid's width and the height its labels take, which do not
  // change with the tile size, so the layout below can fit the tiles to the
  // rest of the bounded height without measuring what it sizes.
  let sectionsEl = $state<HTMLDivElement | null>(null);
  let sectionsBox = $state({ width: 0, labels: 0 });

  $effect(() => {
    if (!sectionsEl) return;
    const content = sectionsEl;
    // Compared locally so the effect does not subscribe to what it writes;
    // the tiles resizing fires the observer without changing either value.
    let last = { width: -1, labels: -1 };
    const measure = () => {
      let labels = 0;
      for (const label of content.querySelectorAll<HTMLElement>(
        ".section-label"
      )) {
        labels += label.offsetHeight;
      }
      const width = content.clientWidth;
      if (width === last.width && labels === last.labels) return;
      last = { width, labels };
      sectionsBox = last;
    };
    const observer = new ResizeObserver(measure);
    observer.observe(content);
    measure();
    return () => observer.disconnect();
  });

  /**
   * Tile grid for the sectioned picker in a bounded host (see
   * section-fill-layout). Null means the host is not bounded, a family is
   * drilled open, or the host is too small, and the tiered grid stands.
   */
  const sectionLayout = $derived.by(() => {
    if (!fill || flat || drill !== null || fillHeight === 0) return null;
    return sectionFillLayout({
      counts: sections.map((section) => section.bases.length),
      width: sectionsBox.width,
      height: gridFillHeight,
      labels: sectionsBox.labels,
    });
  });

  function handleDrillKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    void closeDrill();
  }

  // A drilled view whose subject leaves (the host filters props, or the
  // current prop stops being a fan) returns to the grid on its own.
  $effect(() => {
    if (drill?.kind === "fan-look" && !showFanLook) drill = null;
    if (drill?.kind === "family" && !allBases.includes(drill.base)) {
      drill = null;
    }
  });

  // The fan look (build + cover) is a setting on top of the Fan / Big Fan
  // tile, not a family of tiles. It docks as one chip once a fan is current,
  // the same way Buugeng chirality docks, and drills into the full chooser.
  const showFanLook = $derived(
    showAppearance &&
      ((drill?.kind === "fan-look" && isFanPropType(drill.prop)) ||
        (selectedPropType !== null && isFanPropType(selectedPropType)))
  );
  const detailProp = $derived(
    drill?.kind === "details" || drill?.kind === "fan-look" || isSubDrill(drill)
      ? drill.prop
      : selectedPropType
  );

  // The triangle's grip is a look on top of the tile, like the fan build. It
  // shows as a two-pill row on the hoop styles page, in the triangle's
  // details and on the rail.
  const showGrip = $derived(
    showAppearance && detailProp !== null && isTrianglePropType(detailProp)
  );
  const currentGrip = $derived(normalizeTriangleGrip(triangleGrip));
  function chooseGrip(grip: TriangleGrip) {
    if (currentGrip === grip) return;
    onTriangleGripChange?.(grip);
  }

  // The buugeng's blade style is a look too. It shows as a row of tiles on
  // the buugeng's details page and the buugeng family page, beside Size and
  // the Buugeng pair; Big Buugeng takes the same style.
  const showBuugengStyle = $derived(
    showAppearance &&
      onBuugengStyleChange !== undefined &&
      detailProp !== null &&
      isStyledBuugengPropType(detailProp)
  );
  const currentBuugengStyle = $derived(normalizeBuugengStyle(buugengStyle));
  function chooseBuugengStyle(next: BuugengStyle) {
    if (currentBuugengStyle === next) return;
    onBuugengStyleChange?.(next);
  }
  // The triad's build (Pictograph, Fire, Day) is the same kind of look: a row
  // of tiles on the triad's details page and the triad family page. Big Triad
  // takes the same build; Trigeng and Quiad keep their own art.
  const showTriadBuild = $derived(
    showAppearance &&
      onTriadBuildChange !== undefined &&
      detailProp !== null &&
      isBuiltTriadPropType(detailProp)
  );
  const currentTriadBuild = $derived(normalizeTriadBuild(triadBuild));
  function chooseTriadBuild(next: TriadBuild) {
    if (currentTriadBuild === next) return;
    onTriadBuildChange?.(next);
  }
  // Size is a property of the current prop, not a prop of its own. Every big
  // prop is reached from here, which is why the grid can fold them away.
  const showSize = $derived(
    detailProp !== null &&
      selectablePropSet.has(detailProp) &&
      hasBigVariant(detailProp)
  );
  const sizeIsBig = $derived(detailProp !== null && isBigVariant(detailProp));
  // A details page whose only setting is Size draws it as two picture tiles
  // instead of one line of text.
  const sizeOnlyDetails = $derived(
    showSize &&
      !showGrip &&
      !showBuugengStyle &&
      !showTriadBuild &&
      !(
        chirality !== undefined &&
        detailProp !== null &&
        isBuugengFamilyProp(detailProp)
      )
  );
  function chooseSize(big: boolean) {
    if (detailProp === null || sizeIsBig === big) return;
    const next = toggleBigVariant(detailProp);
    if (drill?.kind === "details") drill = { ...drill, prop: next };
    if (drill?.kind === "fan-look") drill = { ...drill, prop: next };
    if (isSubDrill(drill) && drill.from.kind === "details") {
      drill = { ...drill, from: { ...drill.from, prop: next } };
    }
    onSelect(next);
  }
  // A second, visible door to the picked prop's styles: the family tile opens
  // them too, but only someone who already knows to tap it finds them. Shown
  // while the picked prop's family has more than one style.
  const stylesDoorBase = $derived(
    selectedBase !== null &&
      allBases.includes(selectedBase) &&
      familyCount(selectedBase) !== undefined
      ? selectedBase
      : null
  );
  // On a narrow rail the button has no room beside Colors and Standard / Big
  // (it would wrap, and growing on x would snap the toolbar's height), so it
  // takes its own row under the toolbar. Narrow is under the 34rem rail the
  // details list goes two-column at: 35rem of picker, less the rail's 1rem of
  // padding. A fit-room host keeps its one-line toolbar.
  let rootWidth = $state(0);
  const stylesOwnRow = $derived(
    layout === "rail" && !fitRoom && rootWidth > 0 && rootWidth < remPx() * 35
  );
  function remPx(): number {
    if (typeof document === "undefined") return 16;
    return (
      parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
    );
  }
  function openStyles(base: PropType): void {
    void openDrill({ kind: "family", base, fromChip: true });
  }

  // The buugeng pair the hands hold now, for the rail's pair box. A picker
  // that sets one hand draws the other faintly, as the pair tiles do.
  const chiralitySummary = $derived.by(() => {
    const seam: PropChiralitySeam | undefined = chirality;
    if (!seam) return null;
    const flippedFor = (hand: string): boolean =>
      (
        seam.hands.find((state) => state.hand === hand) ??
        (seam.partner?.hand === hand ? seam.partner : undefined)
      )?.flipped ?? false;
    const leftFlipped = flippedFor("left");
    const rightFlipped = flippedFor("right");
    const only = seam.hands.length === 1 ? seam.hands[0] : undefined;
    return {
      leftFlipped,
      rightFlipped,
      words: buugengPairWords(buugengPairFor(leftFlipped, rightFlipped)),
      dimHand: only
        ? only.hand === "left"
          ? ("right" as const)
          : ("left" as const)
        : null,
    };
  });
  const pairPalette = $derived(resolveViewerCustomColorPair(colors));

  const normalizedFanAppearance = $derived(
    normalizeFanAppearance(fanAppearance)
  );
  const fanLook = $derived(
    fanBuildPreviewOptions(normalizedFanAppearance).find(
      (option) => option.id === normalizedFanAppearance.build
    )
  );
  // Looks traced from another maker's product link back to that maker from
  // the rail heading; the narrow rail shows the short name. The fan look page
  // credits the build in use.
  const RAIL_CREDIT_SHORT_NAMES: Partial<Record<FanBuild, string>> = {
    "flat-grip": "Forged",
    star: "Renegade",
    sense: "Flow DNA",
  };
  type RailCredit = { originator: string; sourceUrl?: string; short: string };
  const railCredit = $derived.by((): RailCredit | undefined => {
    if (drill?.kind === "fan-look") {
      const credit = fanLook?.designCredit;
      const short = fanLook ? RAIL_CREDIT_SHORT_NAMES[fanLook.id] : undefined;
      return credit && short ? { ...credit, short } : undefined;
    }
    return undefined;
  });

  // Track which locked prop (if any) is showing its inline earn tip.
  let lockedTipFor = $state<PropType | null>(null);

  // A pick opens its details only when there is something left to choose.
  function opensDetails(prop: PropType): boolean {
    return (
      showAppearance &&
      (isFanPropType(prop) ||
        hasBigVariant(prop) ||
        isTrianglePropType(prop) ||
        (onBuugengStyleChange !== undefined && isStyledBuugengPropType(prop)) ||
        (onTriadBuildChange !== undefined && isBuiltTriadPropType(prop)) ||
        (chirality !== undefined && isBuugengFamilyProp(prop)))
    );
  }

  // What a family's page can hold for a picked style: its size and grip,
  // and its chirality everywhere but the rail, which has no room for it.
  function familyPageHolds(prop: PropType): boolean {
    return (
      !isFanPropType(prop) &&
      !(
        layout === "rail" &&
        chirality !== undefined &&
        isBuugengFamilyProp(prop)
      )
    );
  }

  function selectProp(prop: PropType): void {
    onSelect(prop);
    if (drill?.kind === "family" && familyPageHolds(prop)) {
      if (!opensDetails(prop)) onChoiceDone?.(prop);
      return;
    }
    if (!opensDetails(prop)) {
      onChoiceDone?.(prop);
      return;
    }
    void openDrill(
      isFanPropType(prop)
        ? { kind: "fan-look", prop }
        : { kind: "details", prop }
    );
  }

  /**
   * Central click router for all tiles: an unlocked prop is selected, a
   * locked one toggles its inline earn tip and never calls onSelect.
   */
  function handleTileClick(prop: PropType) {
    if (
      (prop === PropType.HAND && includeBareHands) ||
      accessMode === "educational" ||
      isUnlocked(prop)
    ) {
      lockedTipFor = null;
      selectProp(prop);
      return;
    }
    lockedTipFor = lockedTipFor === prop ? null : prop;
  }
</script>

<!-- The picker owns vertical drags from its toolbar, gaps, tiles, and drill views
     in every layout, so scrolling props never drags the sheet or tray around it.
     The host's handle, header, close button and backdrop still dismiss it. -->
<div
  bind:this={rootEl}
  bind:clientWidth={rootWidth}
  class="prop-grid-root"
  class:panel={variant === "panel"}
  class:inline={variant === "inline"}
  class:flat
  class:rail={layout === "rail"}
  class:fit-room={fitRoom}
  class:inspector={tileDensity === "inspector"}
  class:host-scroll={scrollMode === "host"}
  class:fluid-sections={fluidSections}
  data-swipe-block
>
  {#snippet sizeControl()}
    <div class="size-toggle" role="group" aria-label={t("settings_prop_size")}>
      <button
        type="button"
        class="size-option"
        class:active={!sizeIsBig}
        aria-pressed={!sizeIsBig}
        onclick={() => chooseSize(false)}>{t("settings_prop_standard")}</button
      >
      <button
        type="button"
        class="size-option"
        class:active={sizeIsBig}
        aria-pressed={sizeIsBig}
        onclick={() => chooseSize(true)}>{t("settings_prop_big")}</button
      >
    </div>
  {/snippet}
  {#snippet gripControl()}
    <div
      class="size-toggle"
      role="group"
      aria-label={t("settings_triangle_grip")}
    >
      {#each TRIANGLE_GRIP_OPTIONS as option (option.id)}
        <button
          type="button"
          class="size-option"
          class:active={currentGrip === option.id}
          aria-pressed={currentGrip === option.id}
          data-testid={`triangle-grip-${option.id}`}
          onclick={() => chooseGrip(option.id)}
          >{t(
            option.id === "corner"
              ? "settings_grip_corner"
              : "settings_grip_side"
          )}</button
        >
      {/each}
    </div>
  {/snippet}
  {#snippet fanControl()}
    <button
      type="button"
      class="look-chip"
      data-testid="fan-look-chip"
      aria-label={t("settings_change_fan_look", {
        look: fanLook?.label ?? normalizedFanAppearance.build,
      })}
      onclick={() =>
        selectedPropType !== null &&
        void openDrill({
          kind: "fan-look",
          prop: selectedPropType,
          fromChip: true,
        })}
    >
      {#if fanLook}
        <img class="look-thumb" src={fanLook.image} alt="" draggable="false" />
      {/if}
      <span class="look-name"
        >{fanLook?.label ?? normalizedFanAppearance.build}</span
      >
      <i class="{actionIconClass('forward')} look-caret" aria-hidden="true"></i>
    </button>
  {/snippet}
  <!-- The Styles button: the picked family's styles screen, the same one its
       tile opens. The rail says "Styles", the roomier grid "Club styles". It
       grows in and out as the pick moves between a family and a single prop. -->
  {#snippet stylesControl(base: PropType, long: boolean)}
    <button
      type="button"
      class="look-chip styles-chip"
      class:long
      data-testid="prop-styles-chip"
      aria-label={t("settings_prop_choose_style", {
        prop: localizedPropName(base),
      })}
      onclick={() => openStyles(base)}
    >
      <span class="styles-label"
        >{long
          ? t("settings_prop_styles", { prop: localizedPropName(base) })
          : t("settings_prop_styles_short")}</span
      >
      <span class="styles-count">{familyCount(base)}</span>
      <i class="{actionIconClass('forward')} look-caret" aria-hidden="true"></i>
    </button>
  {/snippet}
  {#if layout === "rail"}
    <header class="rail-toolbar">
      {#if drill !== null}
        <button
          type="button"
          class="drill-back"
          aria-label={t("settings_back_all_props")}
          onclick={() => void closeDrill()}
        >
          <i class={actionIconClass("back")} aria-hidden="true"></i>
        </button>
        <div class="rail-heading">
          <strong class="drill-title">{drillTitle}</strong>
        </div>
        {#if familyMember !== null}
          {#if showSize}{@render sizeControl()}{/if}
          {#if showGrip}{@render gripControl()}{/if}
        {/if}
        {#if fitRoom && drill.kind === "fan-look" && showSize}
          {@render sizeControl()}
        {/if}
        {#if railCredit && !railCredit.sourceUrl}
          <!-- A maker with no product page yet is credited by name alone. -->
          <span class="rail-credit rail-credit-text"
            ><span class="credit-long">{railCredit.originator}</span><span
              class="credit-short"
              aria-hidden="true">{railCredit.short}</span
            ></span
          >
        {:else if railCredit?.sourceUrl}
          <LinkChip
            class="rail-credit"
            href={railCredit.sourceUrl}
            aria-label={t("settings_design_source", {
              name: railCredit.originator,
            })}
            ><span class="credit-long">{railCredit.originator}</span><span
              class="credit-short"
              aria-hidden="true">{railCredit.short}</span
            ></LinkChip
          >
        {/if}
      {:else}
        <div class="rail-heading">{@render heading?.()}</div>
        {#if showSize}{@render sizeControl()}{/if}
        {#if showGrip}{@render gripControl()}{/if}
        {#if showFanLook}{@render fanControl()}{/if}
        {#if !stylesOwnRow}
          {#if stylesDoorBase !== null}
            <span class="styles-door" transition:growFade={{ axis: "x" }}
              >{@render stylesControl(stylesDoorBase, false)}</span
            >
          {/if}
        {/if}
      {/if}
      <div class="rail-actions">{@render actions?.()}</div>
    </header>
    <!-- On a narrow rail the button has its own row under the toolbar and the
         room to say "Club styles". It grows in and out on y, so the toolbar's
         height and the tiles under it move with it. Moving between the inline
         and own-row spots on a resize swaps in one frame: the outer blocks
         toggle, so the inner local transitions do not play. -->
    {#if stylesOwnRow && drill === null}
      {#if stylesDoorBase !== null}
        <div class="styles-own-row" transition:growFade={{ axis: "y" }}>
          {@render stylesControl(stylesDoorBase, true)}
        </div>
      {/if}
    {/if}
  {/if}
  {#if variant === "panel"}
    <header class="grid-header">
      <h4 class="grid-title">{displayTitle}</h4>
    </header>
  {/if}

  {#snippet tile(prop: PropType, placement?: string)}
    <!--
      Each tile is wrapped in a relative-positioned container so the lock glyph
      and earn-tip can be positioned over / below the button. The click is
      always routed through handleTileClick (via PropGridButton's onSelect
      prop). Size is a setting on a prop, so the single tile of a prop whose
      Big twin is selected is the selected prop too.
    -->
    {@const label = localizedPropName(prop)}
    <div
      class="tile-wrapper"
      style={placement}
      class:locked={prop !== PropType.HAND && !isUnlocked(prop)}
    >
      <PropGridButton
        propType={prop}
        {label}
        selected={isSameProp(selectedPropType, prop) ||
          isSameProp(alsoSelectedPropType, prop)}
        {color}
        buttonProps={{ "data-prop-tile": prop }}
        onSelect={() => handleTileClick(prop)}
        fanAppearance={normalizedFanAppearance}
        triangleGrip={currentGrip}
        buugengStyle={currentBuugengStyle}
        triadBuild={currentTriadBuild}
        {recipeOverrides}
        {colors}
        previewPair={showAppearance}
        singleHand={previewHand ??
          (chirality?.hands.length === 1
            ? chirality.hands[0]?.hand
            : undefined)}
        leftFlipped={chirality?.hands.find(
          (state: import("./prop-chirality-seam").PropChiralityHandState) =>
            state.hand === "left"
        )?.flipped}
        rightFlipped={chirality?.hands.find(
          (state: import("./prop-chirality-seam").PropChiralityHandState) =>
            state.hand === "right"
        )?.flipped}
      />
      {#if prop !== PropType.HAND && !isUnlocked(prop)}
        <i class="fas fa-lock lock-glyph" aria-hidden="true"></i>
        {#if lockedTipFor === prop}
          <span class="earn-tip">{t("settings_earn_by_creating")}</span>
        {/if}
      {/if}
    </div>
  {/snippet}

  {#snippet familyTile(base: PropType, placement?: string)}
    {@const choices = familyChoices(base)}
    {#if choices.length <= 1}
      {@render tile(choices[0] ?? base, placement)}
    {:else}
      <PropGridButton
        propType={familyDisplayProp(base)}
        selected={selectedBase === base || alsoSelectedBase === base}
        badge={familyCount(base)}
        actionLabel={t("settings_prop_choose_style", {
          prop: localizedPropName(base),
        })}
        buttonProps={{
          "aria-expanded": drill?.kind === "family" && drill.base === base,
          "data-family-tile": base,
          "data-live-prop": familyDisplayProp(base),
          style: placement,
        }}
        onSelect={() => void openDrill({ kind: "family", base })}
        {color}
        fanAppearance={normalizedFanAppearance}
        triangleGrip={currentGrip}
        buugengStyle={currentBuugengStyle}
        triadBuild={currentTriadBuild}
        {recipeOverrides}
        {colors}
        previewPair={showAppearance}
        singleHand={previewHand ??
          (chirality?.hands.length === 1
            ? chirality.hands[0]?.hand
            : undefined)}
        leftFlipped={chirality?.hands.find(
          (state: import("./prop-chirality-seam").PropChiralityHandState) =>
            state.hand === "left"
        )?.flipped}
        rightFlipped={chirality?.hands.find(
          (state: import("./prop-chirality-seam").PropChiralityHandState) =>
            state.hand === "right"
        )?.flipped}
      />
    {/if}
  {/snippet}

  <div class="grid-scroll themed-scrollbar" class:drilled={drill !== null}>
    {#if fill}
      <div class="fill-probe" bind:this={probeEl} aria-hidden="true"></div>
    {/if}
    <!-- The sequential decision-screen swap: the grid steps out, the drilled
         view steps in from the right, and back runs the other way. -->
    <Crossfade
      key={drillKey}
      mode="swap"
      motion="step"
      direction={drill === null || drillReturning ? -1 : 1}
      animateHeight={layout !== "rail"}
      fill={layout === "rail"}
    >
      {#if drill !== null}
        <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
        <section
          class="drill-view"
          class:fill={fillHeight > 0}
          class:fan-look-drill={drill.kind === "fan-look"}
          style:height={fillHeight > 0 ? `${fillHeight}px` : undefined}
          aria-label={drillTitle}
          data-escape-shortcut-local
          onkeydown={handleDrillKeydown}
        >
          {#if layout !== "rail"}
            <div class="drill-bar">
              <button
                type="button"
                class="drill-back"
                aria-label={t("settings_back_all_props")}
                onclick={() => void closeDrill()}
              >
                <i class={actionIconClass("back")} aria-hidden="true"></i>
              </button>
              <span class="drill-title">{drillTitle}</span>
              {#if drillEnd}
                <span class="drill-bar-end">{@render drillEnd()}</span>
              {:else if sizeInBar && drill.kind === "fan-look" && showSize && !fitRoom}
                <span class="drill-bar-end">{@render sizeControl()}</span>
              {/if}
            </div>
          {/if}
          {#if drill.kind === "fan-look"}
            <div class="detail-options" class:fill={fillHeight > 0}>
              {#if showSize && !fitRoom && !sizeInBar}{@render sizeControl()}{/if}
              <FanStyleOptionsCore
                fill={fillHeight > 0 && (layout !== "rail" || fitRoom)}
                horizontal={layout === "rail" && !fitRoom}
                room={fitRoom}
                appearance={normalizedFanAppearance}
                propType={drill.prop}
                onchange={onFanAppearanceChange}
              />
            </div>
          {:else if drill.kind === "details" && layout === "rail"}
            <!-- The sheet's details page is a short list that fits its fixed
                 height: Size and Grip keep their two-choice toggles on one
                 line, and a group of tiles that would not fit (Style, Build,
                 Buugeng pair) is a box naming its current value that opens
                 its own screen. One column on a phone, two on the Fold. -->
            {@const detailsProp = drill.prop}
            <div
              class="detail-options detail-list"
              role="group"
              aria-label={t("settings_options_for", { item: drillTitle })}
              class:fill={fillHeight > 0}
            >
              {#if showSize && sizeOnlyDetails}
                <PropSizeRow
                  propType={detailsProp}
                  onChange={chooseSize}
                  {colors}
                  fanAppearance={normalizedFanAppearance}
                  triangleGrip={currentGrip}
                  buugengStyle={currentBuugengStyle}
                  triadBuild={currentTriadBuild}
                  {recipeOverrides}
                />
              {:else if showSize}
                <SettingsDrillRow label={t("settings_size")}>
                  {#snippet control()}{@render sizeControl()}{/snippet}
                </SettingsDrillRow>
              {/if}
              {#if showGrip}
                <SettingsDrillRow label={t("settings_grip")}>
                  {#snippet control()}{@render gripControl()}{/snippet}
                </SettingsDrillRow>
              {/if}
              {#if showBuugengStyle}
                <SettingsDrillRow
                  label={t("settings_buugeng_style")}
                  value={t(BUUGENG_STYLE_LABEL_KEYS[currentBuugengStyle])}
                  data-detail-box="buugeng-style"
                  data-testid="buugeng-style-box"
                  onclick={() => openSub("buugeng-style", detailsProp)}
                />
              {/if}
              {#if showTriadBuild}
                <SettingsDrillRow
                  label={t("settings_fan_build")}
                  value={t(TRIAD_BUILD_LABEL_KEYS[currentTriadBuild])}
                  data-detail-box="triad-build"
                  data-testid="triad-build-box"
                  onclick={() => openSub("triad-build", detailsProp)}
                />
              {/if}
              {#if chirality && chiralitySummary && isBuugengFamilyProp(detailsProp)}
                {@const pair = chiralitySummary}
                <SettingsDrillRow
                  label={t("settings_buugeng_pair")}
                  value={pair.words}
                  data-detail-box="pairs"
                  data-testid="buugeng-pair-box"
                  onclick={() => openPairs(detailsProp)}
                >
                  {#snippet media()}
                    <BuugengPairPreview
                      propType={detailsProp}
                      leftFlipped={pair.leftFlipped}
                      rightFlipped={pair.rightFlipped}
                      leftColor={pairPalette.left}
                      rightColor={pairPalette.right}
                      dimHand={pair.dimHand}
                    />
                  {/snippet}
                </SettingsDrillRow>
              {/if}
            </div>
          {:else if drill.kind === "buugeng-style"}
            {@const styleProp = drill.prop}
            <div class="detail-options sub-screen" class:fill={fillHeight > 0}>
              <BuugengStyleRow
                propType={styleProp}
                style={currentBuugengStyle}
                onChange={chooseBuugengStyle}
                {colors}
                fit
              />
            </div>
          {:else if drill.kind === "triad-build"}
            {@const buildProp = drill.prop}
            <div class="detail-options sub-screen" class:fill={fillHeight > 0}>
              <TriadBuildRow
                propType={buildProp}
                build={currentTriadBuild}
                onChange={chooseTriadBuild}
                {colors}
                fit
              />
            </div>
          {:else if drill.kind === "details"}
            <div
              class="detail-options"
              role="group"
              aria-label={t("settings_options_for", { item: drillTitle })}
              class:fill={fillHeight > 0}
              class:dragging={railDragging}
              onpointerdown={handleRailPointerDown}
              onpointermove={handleRailPointerMove}
              onpointerup={endRailPointer}
              onpointercancel={endRailPointer}
              onclickcapture={handleRailClick}
            >
              {#if showSize && sizeOnlyDetails}
                <PropSizeRow
                  propType={drill.prop}
                  onChange={chooseSize}
                  {colors}
                  fanAppearance={normalizedFanAppearance}
                  triangleGrip={currentGrip}
                  buugengStyle={currentBuugengStyle}
                  triadBuild={currentTriadBuild}
                  {recipeOverrides}
                />
              {:else if showSize}
                <div class="detail-row">
                  <span class="look-label">{t("settings_size")}</span>
                  {@render sizeControl()}
                </div>
              {/if}
              {#if showGrip}
                <div class="detail-row">
                  <span class="look-label">{t("settings_grip")}</span>
                  {@render gripControl()}
                </div>
              {/if}
              {#if showBuugengStyle}
                <BuugengStyleRow
                  propType={drill.prop}
                  style={currentBuugengStyle}
                  onChange={chooseBuugengStyle}
                  {colors}
                  grow={fillHeight > 0}
                />
              {/if}
              {#if showTriadBuild}
                <TriadBuildRow
                  propType={drill.prop}
                  build={currentTriadBuild}
                  onChange={chooseTriadBuild}
                  {colors}
                  grow={fillHeight > 0}
                />
              {/if}
              {#if chirality && isBuugengFamilyProp(drill.prop)}
                <PropChiralityRow
                  propType={drill.prop}
                  hands={chirality.hands}
                  partner={chirality.partner}
                  {colors}
                  onChange={chirality.onChange}
                  onExplain={() => {
                    if (drill?.kind === "details") openPairs(drill.prop);
                  }}
                />
              {/if}
            </div>
          {:else if drill.kind === "pairs"}
            {#if chirality}
              <BuugengPairsExplainer
                propType={drill.prop}
                hands={chirality.hands}
                partner={chirality.partner}
                {colors}
                onChange={chirality.onChange}
                fill={layout === "rail" || fillHeight > 0}
              />
            {/if}
          {:else}
            {#if layout !== "rail"}
              <!-- The picked style's settings, above the tiles that pick it.
                   Each grows in and out on its own as the pick changes. -->
              <div class="family-settings">
                {#if familyMember !== null && showSize}
                  <div class="detail-row" transition:growFade={{ axis: "y" }}>
                    <span class="look-label">{t("settings_size")}</span>
                    {@render sizeControl()}
                  </div>
                {/if}
                {#if familyMember !== null && showGrip}
                  <div class="detail-row" transition:growFade={{ axis: "y" }}>
                    <span class="look-label">{t("settings_grip")}</span>
                    {@render gripControl()}
                  </div>
                {/if}
                {#if familyMember !== null && showBuugengStyle}
                  <div transition:growFade={{ axis: "y" }}>
                    <BuugengStyleRow
                      propType={familyMember}
                      style={currentBuugengStyle}
                      onChange={chooseBuugengStyle}
                      {colors}
                    />
                  </div>
                {/if}
                {#if familyMember !== null && showTriadBuild}
                  <div transition:growFade={{ axis: "y" }}>
                    <TriadBuildRow
                      propType={familyMember}
                      build={currentTriadBuild}
                      onChange={chooseTriadBuild}
                      {colors}
                    />
                  </div>
                {/if}
                {#if familyMember !== null && chirality && isBuugengFamilyProp(familyMember)}
                  <div transition:growFade={{ axis: "y" }}>
                    <PropChiralityRow
                      propType={familyMember}
                      hands={chirality.hands}
                      partner={chirality.partner}
                      {colors}
                      onChange={chirality.onChange}
                      onExplain={() => {
                        if (familyMember !== null) openPairs(familyMember);
                      }}
                    />
                  </div>
                {/if}
              </div>
            {/if}
            <div
              class="drill-tiles"
              role="group"
              aria-label={t("settings_choices_for", { item: drillTitle })}
              class:dragging={railDragging}
              style={balancedColumns(familyTiles.length)}
              style:--family-count={drill.kind === "family"
                ? familyChoices(drill.base).length
                : 0}
              class:comfortable={tileDensity === "comfortable"}
              class:inspector={tileDensity === "inspector"}
              class:fill={drillLayout !== null}
              class:flat-grid={flat && drillLayout === null}
              class:section-buttons={!flat && drillLayout === null}
              style:--drill-cols={drillLayout?.cols}
              style:--drill-row={drillLayout
                ? `${drillLayout.rowHeight}px`
                : undefined}
              bind:this={tilesEl}
              onpointerdown={handleRailPointerDown}
              onpointermove={handleRailPointerMove}
              onpointerup={endRailPointer}
              onpointercancel={endRailPointer}
              onclickcapture={handleRailClick}
            >
              {#each familyTiles as entry, index (entry.style)}
                {@render tile(
                  entry.prop,
                  drillLayout === null
                    ? drillOrphans.get(index)
                    : index === drillLayout.orphanIndex
                      ? columnStart(drillLayout.orphanStart)
                      : undefined
                )}
              {/each}
            </div>
          {/if}
        </section>
      {:else}
        <!-- The lead and the grid's Styles row share one measured box, so a
             bounded grid's tiles fit what is left with or without the row. -->
        {#if lead || layout !== "rail"}
          <div
            class="grid-lead"
            class:inline={leadInline || leadHeaded}
            class:headed={leadHeaded}
            bind:this={leadEl}
          >
            {#if lead}<div class="lead-body">{@render lead()}</div>{/if}
            {#if layout !== "rail" && stylesDoorBase !== null && !stylesAfter}
              <div class="styles-row" transition:growFade={{ axis: "y" }}>
                <!-- Beside the colours the short name keeps the row one line;
                     the button's accessible name still names the family. -->
                {@render stylesControl(
                  stylesDoorBase,
                  !leadInline && !leadHeaded
                )}
              </div>
            {/if}
            {@render leadEnd?.()}
          </div>
        {/if}
        {#if flat}
          {#if wholeNames}
            <div class="word-probe" aria-hidden="true" bind:this={wordProbeEl}>
              {#each flatWords as word (word)}<span>{word}</span>{/each}
            </div>
          {/if}
          <div
            class="flat-grid"
            role="group"
            aria-label={t("settings_prop_choices")}
            class:dragging={railDragging}
            class:comfortable={tileDensity === "comfortable"}
            class:inspector={tileDensity === "inspector"}
            class:fill={flatLayout !== null}
            class:nameless={flatLayout?.nameless}
            class:whole-names={wholeNames && flatLayout !== null}
            style:height={flatLayout ? `${gridFillHeight}px` : undefined}
            style:--flat-cols={flatLayout?.cols}
            style:--flat-half={flatLayout
              ? `${flatLayout.halfTrack}px`
              : undefined}
            style:--flat-row={flatLayout
              ? `${flatLayout.rowHeight}px`
              : undefined}
            bind:this={flatEl}
            onpointerdown={handleRailPointerDown}
            onpointermove={handleRailPointerMove}
            onpointerup={endRailPointer}
            onpointercancel={endRailPointer}
            onclickcapture={handleRailClick}
          >
            {#each allBases as base, index (base)}
              {#if sectionStarts.has(base)}
                <span class="section-name-hidden" role="heading" aria-level="3"
                  >{sectionStarts.get(base)}</span
                >
              {/if}
              {@render familyTile(
                base,
                flatLayout && index === flatLayout.orphanIndex
                  ? columnStart(flatLayout.orphanStart)
                  : undefined
              )}
            {/each}
          </div>
        {:else}
          <div
            class="grid-content"
            class:fill={sectionLayout !== null}
            style:min-height={sectionLayout ? `${gridFillHeight}px` : undefined}
            style:--fill-tile={sectionLayout
              ? `${sectionLayout.tile}px`
              : undefined}
            bind:this={sectionsEl}
          >
            {#each sections as section, i}
              {@const fillCols = sectionLayout
                ? balancedCount(section.bases.length, sectionLayout.cols)
                : 0}
              {@const orphan = sectionLayout
                ? centeredOrphan(section.bases.length, fillCols)
                : null}
              <div class="prop-section" class:primary={i === 0}>
                <div
                  class="section-label"
                  class:first={i === 0}
                  data-page-heading
                >
                  {section.label}
                </div>
                <div
                  class="section-buttons"
                  class:single={section.bases.length === 1}
                  style={section.columns}
                  style:--fill-cols={sectionLayout ? fillCols : undefined}
                >
                  {#each section.bases as base, index (base)}
                    {@render familyTile(
                      base,
                      sectionLayout === null
                        ? section.orphans.get(index)
                        : index === orphan?.index
                          ? columnStart(orphan.start)
                          : undefined
                    )}
                  {/each}
                </div>
              </div>
            {/each}
          </div>
        {/if}
      {/if}
    </Crossfade>
  </div>
  {#if stylesAfter && layout !== "rail" && stylesDoorBase !== null && drill === null}
    <div class="styles-after">
      {@render stylesControl(stylesDoorBase, true)}
    </div>
  {/if}
</div>

<style>
  .section-name-hidden {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }

  .styles-after {
    display: flex;
    flex: none;
    padding-top: 10px;
  }

  .rail-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.375rem 0.625rem;
    padding: 0.375rem 0.75rem;
    flex: 0 0 auto;
  }
  .rail-heading {
    flex: 1;
    min-width: 3rem;
  }
  .rail-actions {
    flex: 0 0 auto;
    margin-left: auto;
  }
  .rail-toolbar :global(.rail-credit) {
    flex: 0 0 auto;
    margin-left: 0.25rem;
    font-size: var(--font-size-min, 14px);
  }
  .rail-credit-text {
    color: var(--theme-text-dim, currentColor);
    white-space: nowrap;
  }
  .credit-short {
    display: none;
  }
  @media (max-width: 480px) {
    .rail-toolbar {
      column-gap: 0.375rem;
    }
    .rail-toolbar :global(.rail-credit) {
      margin-left: 0.1rem;
    }
    .credit-long {
      display: none;
    }
    .credit-short {
      display: inline;
    }
  }
  .rail-toolbar .size-toggle {
    padding: 0;
    gap: 0;
  }
  .rail-toolbar .size-option {
    min-height: 44px;
    padding-inline: 0.625rem;
  }
  .rail-toolbar .look-chip {
    max-width: 100%;
    width: max-content;
    flex: 0 0 auto;
  }
  .rail-toolbar .look-name {
    overflow: visible;
    text-overflow: clip;
    white-space: normal;
    overflow-wrap: anywhere;
  }
  .rail-toolbar .look-thumb {
    width: 40px;
  }
  .rail .grid-scroll {
    overflow: hidden;
    padding: 0.25rem 0.5rem 0.5rem;
    container: prop-rail / size;
  }
  .rail .flat-grid {
    height: 100%;
    grid-template-columns: none;
    grid-template-rows: repeat(2, minmax(0, 1fr));
    grid-auto-flow: column;
    grid-auto-columns: clamp(8.5rem, 24cqw, 12rem);
    gap: 0.5rem;
    overflow-x: auto;
    overflow-y: hidden;
    padding: 0.25rem;
    scroll-snap-type: x proximity;
    scroll-padding-inline: 0.25rem;
    overscroll-behavior-x: contain;
    touch-action: pan-x pinch-zoom;
    scrollbar-width: thin;
    cursor: grab;
  }
  .rail .flat-grid.dragging {
    cursor: grabbing;
    scroll-snap-type: none;
    user-select: none;
  }
  .rail .flat-grid > :global(*) {
    min-height: 0;
    scroll-snap-align: start;
  }
  .rail .flat-grid :global(.prop-button) {
    height: 100%;
    min-height: 0;
    aspect-ratio: auto;
  }
  .rail .drill-view {
    height: 100%;
    display: grid;
    grid-template-rows: minmax(0, 1fr);
  }
  .rail .drill-view > .detail-options {
    height: 100%;
    min-height: 0;
  }
  .rail .drill-tiles.flat-grid.dragging {
    cursor: grabbing;
    scroll-snap-type: none;
    user-select: none;
  }
  /* The sheet's details page: a short list in the sheet's fixed height, one
     column on a phone and two once the rail is Fold-wide. Nothing scrolls;
     a group that would not fit is a box that opens its own screen. */
  .rail .drill-view > .detail-list {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    grid-auto-rows: min-content;
    align-content: center;
    gap: 0.5rem;
    padding: 0 0.25rem;
  }
  @container prop-rail (min-width: 34rem) {
    .rail .drill-view > .detail-list {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      column-gap: 0.75rem;
    }
  }
  .rail .detail-list > :global(.drill-row) {
    min-width: 0;
    padding-block: 0.5rem;
    --drill-row-media-width: 3.5rem;
    --drill-row-media-height: 2.75rem;
  }
  /* Size and Grip: the toggle is already a touch target, so the box sits
     close around it and keeps the boxes' height. */
  .rail .detail-list > :global(.drill-row.has-control) {
    padding-block: 0.25rem;
  }
  .rail .detail-list :global(.row-media .pair-crop) {
    height: 100%;
    width: auto;
    border-radius: 6px;
  }
  /* A Style or Build screen a box opened: that row's tiles, centred in the
     sheet's height. */
  .rail .drill-view > .detail-options.sub-screen {
    justify-content: center;
    padding: 0;
  }
  .rail .drill-view.fan-look-drill > .detail-options {
    overflow: hidden;
  }
  .rail
    .drill-view.fan-look-drill
    > .detail-options
    > :global(.fan-style-options) {
    flex: 1 1 0;
    height: auto;
    min-height: 0;
  }
  .rail .drill-tiles.flat-grid {
    height: 100%;
    min-height: 0;
    grid-template-columns: none;
    grid-template-rows: minmax(0, 1fr);
    grid-auto-flow: column;
    grid-auto-columns: clamp(8.5rem, 24cqw, 12rem);
    overflow-x: auto;
    overflow-y: hidden;
    overscroll-behavior-x: contain;
    scroll-snap-type: x proximity;
    scrollbar-width: thin;
    touch-action: pan-x pinch-zoom;
    cursor: grab;
  }
  .rail .drill-tiles.flat-grid > :global(*) {
    scroll-snap-align: start;
  }
  .rail .drill-tiles.flat-grid :global(.prop-button) {
    height: 100%;
    min-height: 0;
    aspect-ratio: auto;
  }
  .rail .drill-view > :global(.fan-style-options) {
    flex: 1;
    min-height: 0;
  }
  @container prop-rail (max-height: 15rem) {
    .rail .flat-grid {
      grid-template-rows: minmax(0, 1fr);
    }
  }
  /* A host that never scrolls: the rail stops being a carousel. The fill grid's
     tracks hold every prop, and a drill wraps what it has to say. */
  .fit-room.rail .grid-scroll {
    padding: 0;
  }
  .fit-room {
    --min-touch-target: 2rem;
  }
  .fit-room .rail-toolbar {
    flex-wrap: nowrap;
    padding: 2px 2px 0.25rem;
  }
  .fit-room .rail-toolbar .size-option {
    min-height: 2rem;
  }
  .fit-room .rail-toolbar :global(.compact-color-button) {
    padding-block: 2px;
  }
  .fit-room .rail-heading {
    min-width: 0;
  }
  .fit-room .rail-heading .drill-title {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  /* The look chip keeps its picture beside the size choice on a phone. */
  @container prop-grid (max-width: 24rem) {
    .fit-room .rail-toolbar .look-name {
      display: none;
    }
  }
  .fit-room .drill-tiles.fill {
    gap: 4px;
  }
  .fit-room .drill-tiles.fill :global(.prop-button) {
    min-height: 0;
    padding: 2px 3px;
    gap: 1px;
  }
  .fit-room .drill-tiles.fill :global(.prop-label) {
    display: -webkit-box;
    overflow: hidden;
    font-size: var(--font-size-compact, 12px);
    line-height: 1.05;
    white-space: normal;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    line-clamp: 2;
  }
  .fit-room .drill-tiles.fill :global(.prop-composition-preview) {
    width: 100%;
    max-height: 100%;
  }
  .flat-grid.nameless :global(.variant-badge) {
    top: 3px;
    left: 5px;
  }
  .flat-grid.nameless :global(.checkmark-container) {
    top: 1px;
    right: 1px;
  }
  .flat-grid.nameless :global(.ios-checkmark) {
    width: 12px;
    height: 12px;
    font-size: 7px;
  }
  /* The picker sits flush to its box, which would clip the ring outside. */
  .fit-room .rail-toolbar .drill-back:focus-visible {
    outline-offset: -2px;
  }
  .fit-room.rail .flat-grid.fill {
    grid-template-rows: none;
    grid-auto-flow: row;
    grid-auto-columns: auto;
    gap: 4px;
    overflow: hidden;
    padding: 0;
    scroll-snap-type: none;
    touch-action: auto;
    cursor: auto;
  }
  .fit-room.rail .flat-grid.fill :global(.prop-button) {
    min-height: 0;
    padding: 2px;
    gap: 2px;
  }
  .flat-grid.nameless :global(.prop-label) {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
  .flat-grid.nameless :global(.prop-image-container .prop-composition-preview) {
    width: 100%;
    max-height: 100%;
  }
  .fit-room.rail .drill-view > .detail-list {
    gap: 4px;
    padding: 0;
  }
  @container prop-grid (max-width: 500px) {
    .rail-toolbar .look-chip {
      order: 1;
      margin-left: auto;
    }
  }
  .prop-grid-root {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 0;
    width: 100%;
    height: 100%;
    min-height: 0;
    flex: 1;
    container-type: inline-size;
    container-name: prop-grid;
  }

  .prop-grid-root.panel {
    background: var(--theme-card-bg);
    border: 1px solid var(--theme-stroke);
    border-radius: 12px;
  }

  .prop-grid-root.inline {
    background: transparent;
    border: none;
    border-radius: 0;
  }

  .prop-grid-root.host-scroll {
    height: auto;
    flex: none;
  }

  .prop-grid-root.host-scroll .grid-scroll {
    flex: none;
    overflow: visible;
  }

  .grid-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 12px 12px 0;
    flex-shrink: 0;
  }

  .grid-title {
    margin: 0;
    font-size: var(--font-size-compact, 12px);
    font-weight: 600;
    color: var(--theme-text-dim);
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .grid-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    overflow-x: hidden;
    padding: 14px 18px 20px;
    scrollbar-width: thin;
  }

  /* The flat picker is a dense dock; it does not need the drawer's
     roomy bottom padding. */
  .prop-grid-root.flat .grid-scroll {
    padding-bottom: 10px;
  }

  .grid-content {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  /* The wrapper is inert for existing pickers. Roomy hosts opt into an
     authored section layout below without changing the registry or tiles. */
  .prop-section {
    display: contents;
  }

  /* Flat mode: one dense grid, no sections — maximize visible prop count. */
  .flat-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(52px, 1fr));
    gap: 6px;
    padding: 0 2px;
  }
  .flat-grid :global(.prop-button) {
    width: 100%;
    padding: 6px 3px 5px;
    gap: 3px;
    border-radius: 10px;
    aspect-ratio: 1 / 1.15;
  }
  .flat-grid :global(.prop-label) {
    font-size: var(--font-size-compact, 12px);
  }
  .flat-grid :global(.prop-image-container .prop-composition-preview) {
    width: 75%;
    max-height: 75%;
  }

  /* A desktop sidebar has room for readable tiles: five per row at ~85px
     keeps every prop in view in a 750px-tall panel with no scrollbar. */
  @container prop-grid (min-width: 440px) {
    .flat-grid {
      grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
      gap: 8px;
    }
  }

  /* A bounded host (the wide sidebar) hands the flat grid its whole page and
     the tiles share it: the column count that makes the largest tile, rows
     sized to land on the floor, on doubled tracks so a short last row can
     start one track in and centre itself. See flatLayout. */
  .flat-grid.fill {
    grid-template-columns: repeat(calc(var(--flat-cols) * 2), var(--flat-half));
    grid-auto-rows: var(--flat-row);
    gap: 8px;
    padding: 0;
    align-content: center;
    justify-content: center;
  }

  .flat-grid.fill > :global(*) {
    grid-column-end: span 2;
    min-height: 0;
  }

  .flat-grid.fill :global(.prop-button) {
    height: 100%;
    aspect-ratio: auto;
  }

  /* One level down there are only a handful of tiles, so even the phone
     dock can afford the readable size: three per row with whole names. */
  .drill-view .flat-grid {
    grid-template-columns: repeat(auto-fill, minmax(80px, 1fr));
    gap: 8px;
  }

  /* A fill grid already sizes its tiles to the host; comfortable only sets
     the unbounded grid's track floor and tile shape. */
  .flat-grid.comfortable:not(.fill) {
    grid-template-columns: repeat(
      auto-fit,
      minmax(var(--prop-comfortable-min, 8rem), 1fr)
    );
    gap: 0.6rem;
  }
  .flat-grid.comfortable:not(.fill) :global(.prop-button) {
    min-height: 6.75rem;
    aspect-ratio: 1.25;
    padding: 0.5rem;
  }
  .flat-grid.comfortable :global(.prop-label) {
    font-size: var(--font-size-min, 0.875rem);
    white-space: normal;
  }

  /* An editor needs the catalog beside its canvas even when only a few rows
     fit. Keep artwork compact, let names wrap, and scroll this region alone. */
  .prop-grid-root.inspector .grid-scroll {
    padding: 8px 4px;
    scrollbar-gutter: stable;
    overscroll-behavior-y: contain;
  }
  .flat-grid.inspector {
    grid-template-columns: repeat(auto-fill, minmax(96px, 1fr));
    grid-auto-rows: 108px;
    gap: 8px;
    align-content: start;
  }
  .flat-grid.inspector :global(.prop-button) {
    height: 100%;
    min-height: 44px;
    aspect-ratio: auto;
    padding: 6px;
    gap: 2px;
    justify-content: center;
  }
  .flat-grid.inspector :global(.prop-image-container) {
    flex: none;
    height: 56px;
  }
  .flat-grid.inspector
    :global(.prop-image-container .prop-composition-preview) {
    width: 56px;
    height: 56px;
    max-height: 100%;
  }
  .flat-grid.inspector :global(.prop-label) {
    font-size: var(--font-size-min, 14px);
    white-space: normal;
  }

  .section-label {
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    color: var(--theme-text-dim);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    padding: 16px 2px 8px;
    text-align: left;
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.08));
  }

  .section-label.first {
    border-top: none;
    padding-top: 2px;
  }

  /* Sections and the drilled family grid read their balanced counts
     (--c2 ... --c12) from balancedColumns; the fallbacks are each tier's
     full count. Each tile spans two tracks, as in a bounded host, so the
     tile that starts a short last row can start one track in at each tier
     (its --orphan-cN from tierOrphans) and the row sits centred. */
  .section-buttons {
    --tier-cols: var(--c2, 2);
    --tier-tile: 124px;
    display: grid;
    grid-template-columns: repeat(
      calc(var(--tier-cols) * 2),
      minmax(0, calc((var(--tier-tile) - 10px) / 2))
    );
    gap: 10px;
    justify-content: center;
    padding: 0 2px;
  }
  .section-buttons:not(.single) > :global(*) {
    grid-column: var(--orphan-c2, auto) / span 2;
  }
  .prop-grid-root.fluid-sections .section-buttons {
    grid-template-columns: repeat(auto-fit, minmax(8.75rem, 10.5rem));
    justify-content: center;
  }
  .prop-grid-root.fluid-sections .section-buttons > :global(*) {
    grid-column: auto;
  }

  .prop-grid-root.fluid-sections .grid-content {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 8px 20px;
  }

  .prop-grid-root.fluid-sections .prop-section {
    display: block;
    min-width: 0;
  }

  .section-buttons.single {
    grid-template-columns: minmax(0, 124px);
  }

  .section-buttons :global(.prop-button) {
    width: 100%;
  }

  /* A bounded host hands the sections its whole height (see sectionLayout):
     one tile size for every section, each balanced within the column cap,
     and the block centred in whatever the size cap leaves. */
  .grid-content.fill {
    justify-content: center;
  }

  /* Doubled tracks, as the drilled and flat grids use, so a short last row
     can start one track in and sit centred under the full ones. */
  .grid-content.fill .section-buttons {
    grid-template-columns: repeat(
      calc(var(--fill-cols) * 2),
      calc((var(--fill-tile) - 10px) / 2)
    );
  }

  .grid-content.fill .section-buttons > :global(*) {
    /* End-only, so an inline column start on the orphan keeps its span. */
    grid-column-end: span 2;
  }

  /* Its parts are spaced from the tiles by their own padding, so the
     measured height a bounded grid gives up includes the gap. */
  .grid-lead {
    flex: 0 0 auto;
  }

  /* Reports the scroller's bounded height to script; see fillHeight. */
  .fill-probe {
    float: left;
    width: 0;
    height: 100%;
    pointer-events: none;
  }

  /* One level down: a family's styles or the fan look behind a back bar. In
     a bounded host the view is exactly the scroller's height and its tiles
     share that room; elsewhere it hugs tiles at the grid's own size. */
  .drill-view {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
    box-sizing: border-box;
  }

  .drill-tiles {
    min-width: 0;
  }

  .drill-tiles.fill {
    display: grid;
    flex: 1;
    min-height: 0;
    grid-template-columns: repeat(
      calc(var(--drill-cols, 3) * 2),
      minmax(0, 1fr)
    );
    grid-auto-rows: var(--drill-row, auto);
    gap: 10px;
    align-content: center;
  }

  .drill-tiles.fill .tile-wrapper {
    /* End-only, so an inline column start on the orphan keeps its span. */
    grid-column-end: span 2;
    min-height: 0;
  }

  .drill-tiles.fill :global(.prop-button) {
    height: 100%;
    aspect-ratio: auto;
  }

  .drill-view.fill > :global(.fan-style-options) {
    flex: 1;
    min-height: 0;
  }

  .detail-options {
    display: flex;
    flex-direction: column;
    gap: 12px;
    min-width: 0;
  }

  .detail-options.fill {
    flex: 1;
    min-height: 0;
    /* Vertical only: a subpixel card edge must not raise a sideways bar. */
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    scrollbar-width: thin;
    padding: 0 2px 8px;
  }

  .detail-options.fill > :global(.fan-style-options) {
    flex: 1;
    min-height: 0;
  }

  /* Its rows carry their own top margin so each can grow from nothing; the
     negative margin takes back the view's gap while none is showing. */
  .family-settings {
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    margin-top: -12px;
  }

  .family-settings > * {
    margin-top: 12px;
  }

  .family-settings :global(.chirality-row) {
    margin: 0;
  }

  .detail-row {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .drill-bar {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .drill-back {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    width: var(--min-touch-target, 44px);
    height: var(--min-touch-target, 44px);
    padding: 0;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.16));
    border-radius: 999px;
    background: var(--theme-card-bg, rgba(0, 0, 0, 0.5));
    color: var(--theme-text);
    font-size: 14px;
    cursor: pointer;
    transition:
      border-color
        var(--transition-fast, var(--duration-fast) var(--ease-standard)),
      background-color
        var(--transition-fast, var(--duration-fast) var(--ease-standard));
  }

  .drill-back i {
    width: auto;
  }

  .drill-back:hover {
    border-color: color-mix(in srgb, var(--theme-accent, #8b6cff) 70%, white);
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b6cff) 14%,
      var(--theme-card-bg, rgba(0, 0, 0, 0.5))
    );
  }

  .drill-back:focus-visible {
    outline: 2px solid var(--theme-accent, #8b6cff);
    outline-offset: 2px;
  }

  .drill-bar-end {
    display: flex;
    flex: 0 0 auto;
    margin-inline-start: auto;
  }

  .drill-title {
    min-width: 0;
    overflow: hidden;
    color: var(--theme-text);
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .size-toggle {
    display: flex;
    flex: 0 0 auto;
    gap: 4px;
    padding: 3px;
    border-radius: 12px;
    background: var(--theme-card-bg, rgba(0, 0, 0, 0.55));
  }

  .size-option {
    padding: 6px 14px;
    border: none;
    border-radius: 9px;
    background: transparent;
    color: var(--theme-text-muted, rgba(255, 255, 255, 0.65));
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
    cursor: pointer;
  }

  .size-option.active {
    background: var(--theme-accent, #8b6cff);
    color: #fff;
  }

  .look-label {
    flex: 0 0 auto;
    color: var(--theme-text);
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
  }

  .look-chip {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: var(--min-touch-target, 44px);
    padding: 4px 12px 4px 4px;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.16));
    border-radius: 999px;
    background: var(--theme-card-bg, rgba(0, 0, 0, 0.5));
    color: var(--theme-text);
    font: inherit;
    font-size: var(--font-size-min, 14px);
    font-weight: 600;
    cursor: pointer;
    transition:
      border-color
        var(--transition-fast, var(--duration-fast) var(--ease-standard)),
      background-color
        var(--transition-fast, var(--duration-fast) var(--ease-standard));
  }

  .look-chip:hover {
    border-color: color-mix(in srgb, var(--theme-accent, #8b6cff) 70%, white);
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b6cff) 14%,
      var(--theme-card-bg, rgba(0, 0, 0, 0.5))
    );
  }

  .look-chip:focus-visible {
    outline: 2px solid var(--theme-accent, #8b6cff);
    outline-offset: 2px;
  }

  .look-thumb {
    flex: 0 0 auto;
    width: 64px;
    height: 32px;
    border-radius: 999px;
    object-fit: cover;
    background: #070911;
  }

  .look-name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .look-caret {
    flex: 0 0 auto;
    width: auto;
    color: var(--theme-text-dim);
    font-size: 11px;
  }

  /* The Styles button is a look chip with no picture: a label, the number of
     styles, and the chevron that says it opens a screen. */
  .styles-chip {
    flex: 0 0 auto;
    gap: 8px;
    padding: 4px 12px 4px 14px;
    white-space: nowrap;
  }
  .styles-label {
    min-width: 0;
  }
  .styles-count {
    display: inline-grid;
    place-items: center;
    min-width: 1.5rem;
    height: 1.5rem;
    padding: 0 0.375rem;
    border-radius: 999px;
    box-sizing: border-box;
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b6cff) 22%,
      transparent
    );
    color: var(--theme-text);
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
    font-variant-numeric: tabular-nums;
    line-height: 1;
  }
  .styles-door {
    display: flex;
    flex: 0 0 auto;
  }
  /* The narrow rail's own row under the toolbar: the chip content-wide on the
     left. Its spacing is padding, which growFade collapses with it. */
  .styles-own-row {
    display: flex;
    flex: 0 0 auto;
    justify-content: flex-start;
    padding: 0 0.75rem 0.375rem;
  }
  .styles-row {
    display: flex;
    padding-bottom: 12px;
  }
  .lead-body {
    padding-bottom: 12px;
  }
  /* A short sheet: the colours button and the Styles button on one row. */
  .grid-lead.inline {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0 8px;
    padding-bottom: 8px;
  }
  .grid-lead.inline > .lead-body,
  .grid-lead.inline > .styles-row {
    padding-bottom: 0;
  }
  /* The host's header folded into this row (a short sheet whose tiles play):
     its title first, then Colors and Styles as 44 px round buttons beside its
     close button. Anything wider the host adds wraps onto a line of its own. */
  .grid-lead.headed {
    gap: 8px;
  }
  .grid-lead.headed > .lead-body {
    display: flex;
    flex: 1 1 0;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }
  .grid-lead.headed .styles-chip {
    justify-content: center;
    gap: 0;
    width: var(--min-touch-target, 44px);
    padding: 0;
  }
  .grid-lead.headed .styles-label,
  .grid-lead.headed .styles-chip .look-caret {
    display: none;
  }
  .grid-lead.headed :global(.compact-color-button) {
    gap: 0;
    width: var(--min-touch-target, 44px);
    padding: 0;
  }
  .grid-lead.headed :global(.compact-color-button > span:last-child) {
    display: none;
  }
  /* Whole names: every word whole, at most two lines, never an ellipsis.
     The column rule in flatLayout keeps the widest word inside a tile. */
  .flat-grid.whole-names :global(.prop-button) {
    padding: 4px 3px;
    gap: 2px;
  }
  .flat-grid.whole-names :global(.prop-label) {
    flex: 0 0 auto;
    overflow: visible;
    font-size: var(--font-size-compact, 12px);
    line-height: 1.1;
    white-space: normal;
    text-overflow: clip;
    overflow-wrap: normal;
    hyphens: none;
  }
  .word-probe {
    position: absolute;
    visibility: hidden;
    pointer-events: none;
    height: 0;
    overflow: hidden;
    font-size: var(--font-size-compact, 12px);
    font-weight: 600;
    letter-spacing: -0.1px;
    white-space: nowrap;
  }
  .word-probe > span {
    display: inline-block;
  }

  @media (prefers-reduced-motion: reduce) {
    .look-chip,
    .drill-back {
      transition: none;
    }
  }

  @container prop-grid (min-width: 360px) {
    .section-buttons:not(.single) {
      --tier-cols: var(--c3, 3);
    }
    .section-buttons:not(.single) > :global(*) {
      grid-column-start: var(--orphan-c3, auto);
    }
  }

  @container prop-grid (min-width: 550px) {
    .section-buttons:not(.single) {
      --tier-cols: var(--c4, 4);
      --tier-tile: 118px;
    }
    .section-buttons:not(.single) > :global(*) {
      grid-column-start: var(--orphan-c4, auto);
    }
  }

  @container prop-grid (min-width: 700px) {
    .section-buttons:not(.single) {
      --tier-cols: var(--c6, 6);
      --tier-tile: 112px;
    }
    .section-buttons:not(.single) > :global(*) {
      grid-column-start: var(--orphan-c6, auto);
    }

    .prop-grid-root.fluid-sections .grid-content {
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .prop-grid-root.fluid-sections .prop-section.primary {
      grid-column: 1 / -1;
    }
  }

  @container prop-grid (min-width: 850px) {
    .section-buttons:not(.single) {
      --tier-cols: var(--c8, 8);
    }
    .section-buttons:not(.single) > :global(*) {
      grid-column-start: var(--orphan-c8, auto);
    }
  }

  /* A wide monitor's picker: more of each section on one row instead of
     the same eight tiles stranded in the middle of the card. */
  @container prop-grid (min-width: 1250px) {
    .section-buttons:not(.single) {
      --tier-cols: var(--c10, 10);
    }
    .section-buttons:not(.single) > :global(*) {
      grid-column-start: var(--orphan-c10, auto);
    }
  }

  @container prop-grid (min-width: 1500px) {
    .section-buttons:not(.single) {
      --tier-cols: var(--c12, 12);
    }
    .section-buttons:not(.single) > :global(*) {
      grid-column-start: var(--orphan-c12, auto);
    }
  }

  /* Reduced motion */
  @media (prefers-reduced-motion: reduce) {
    .grid-scroll {
      scroll-behavior: auto;
    }
  }

  /* ─── Tile wrapper: lock / earn-tip overlay system ─── */

  /*
    The wrapper is a transparent pass-through for unlocked tiles (width/height
    match the inner button). For locked tiles it becomes a positioned container
    that carries the lock glyph + earn-tip.
  */
  .tile-wrapper {
    position: relative;
    /* Match sizing of PropTypeButton in each grid context — the button already
       sizes itself; the wrapper just needs to be as wide/tall as its child. */
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }

  .tile-wrapper.locked :global(.prop-button) {
    opacity: 0.4;
  }

  .tile-wrapper.locked:hover :global(.prop-button) {
    opacity: 0.55;
  }

  .lock-glyph {
    position: absolute;
    bottom: 4px;
    right: 4px;
    font-size: 0.7rem;
    opacity: 0.8;
    pointer-events: none;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.5));
  }

  .earn-tip {
    position: absolute;
    bottom: 0;
    left: 50%;
    transform: translateX(-50%) translateY(calc(100% + 4px));
    font-size: 0.65rem;
    opacity: 0.85;
    white-space: nowrap;
    background: var(--theme-card-bg, rgba(18, 18, 28, 0.95));
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.7));
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-radius: 4px;
    padding: 2px 6px;
    pointer-events: none;
    z-index: 20;
  }
</style>
