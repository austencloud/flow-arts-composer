/**
 * Grid Calculation Utilities
 *
 * Pure functions for calculating grid layout dimensions and positions.
 * These are NOT reactive - they take inputs and return outputs.
 * The component's $derived will call these with reactive values.
 */

import type { DeviceDetector } from "#lib/shared/device/services/device-detector.js";
import {
  getMaxColumnsForBeatCount,
  getStepFrameLayout,
} from "#lib/shared/create/domain/step-frame-layouts.js";

export interface GridLayout {
  rows: number;
  columns: number;
  totalColumns: number;
  cellSize: number;
  maxColumns: number;
}

export interface GridSizingConfig {
  minCellSize?: number;
  maxCellSize?: number;
  widthPaddingRatio?: number;
  heightPaddingRatio?: number;
  heightSizingRowThreshold?: number;
  columnBreakpoint?: number;
  isSideBySideLayout?: boolean;
  manualColumnCount?: number | null;
  /**
   * Keep a wide workspace on a predictable step-column count and size cells
   * from width so adding another row does not resize every existing step.
   * Explicit manual columns, used for LOOP alignment, still win.
   */
  stableColumnCount?: number | null;
  /** Cap step columns when the grid is narrower than columnBreakpoint. */
  narrowMaxColumns?: number | null;
  /** Let a narrow grid scroll vertically instead of shrinking cells to its height. */
  preferWidthSizingOnNarrow?: boolean;
  /**
   * Let a start placement or two-step build grow from width on a narrow surface,
   * even when that makes the cells taller than their host.
   *
   * This is useful in the full Composer workspace, where the user benefits from
   * a large early-build target and can scroll. Embedded side-by-side demos can
   * opt out so a narrow pane is not mistaken for a phone.
   */
  allowFewStepOverflowOnNarrow?: boolean;
  /**
   * Fit every step inside the container instead of holding a column count.
   *
   * A preview pane receives a finished sequence in a box it cannot grow, so
   * scrolling to reach step 13 of 16 is a defect, not an overflow. This mode
   * searches the column counts the container can afford and keeps whichever
   * one yields the largest cell that still fits BOTH dimensions — a 16-step
   * sequence in a wide, short card lands on 6x3, not the 4x4 that scrolls.
   *
   * Yields to legibility: when no column count fits the pane at minCellSize —
   * a phone card can afford roughly 32px a cell for sixteen steps — the
   * ordinary sizing policy comes back, so the reader gets big pictographs to
   * scroll instead of sixteen unreadable dots.
   *
   * Mutually exclusive with stableColumnCount by construction: pinning a
   * column count is for a workspace the user builds into one step at a time.
   */
  fitAllSteps?: boolean;
  /**
   * Lay steps out in rows of up to eight while every cell still gets
   * LONG_ROW_MIN_CELL_SIZE, instead of wrapping at four for bigger cells.
   *
   * For the Create workspace, where the sequence reads left to right like a
   * line of music: in a desktop window around 2000px wide, eight steps as
   * two rows of four left a box of 180px cells floating in empty space, and
   * Austen preferred one row of eight at about 100px (2026-10-23). When eight
   * columns would drop below the floor, the ordinary policy comes back.
   */
  preferLongRows?: boolean;
  /**
   * The cell size below which a pictograph stops reading (see
   * MIN_LEGIBLE_PICTOGRAPH_SIZE), for surfaces that would rather scroll than
   * shrink. When set:
   *
   * - fitAllSteps only fits when every step gets at least this size;
   * - no sizing branch crushes cells below it to fit a short host, unless
   *   the width itself cannot afford it, in which case width decides;
   * - a grid that has to scroll sizes its cells to show MIN_VISIBLE_ROWS
   *   whole rows, so the user sees where the next row starts and scrolls
   *   the grid itself to reach the rest.
   *
   * Without it the older policy stands: cells may shrink to minCellSize.
   */
  legibleCellSize?: number | null;
}

/** Whole rows a scrolling legible grid keeps in view. */
export const MIN_VISIBLE_ROWS = 2;

/**
 * Room StepGrid's editable workbench keeps on each side of the grid for the
 * selected cell's glow and scale pop. A passive preview reserves 4px.
 */
export const WORKBENCH_EDGE_RESERVE = 16;

// These values mirror WorkspaceGrid's gap and scroll-wrapper padding.
const GRID_GAP = 1;
const SCROLL_CONTAINER_PADDING = 8;

/** Smallest cell a long row may use; Assemble's readable floor elsewhere too. */
const LONG_ROW_MIN_CELL_SIZE = 88;
const LONG_ROW_MAX_COLUMNS = 8;

const DEFAULT_SIZING: Omit<
  Required<GridSizingConfig>,
  | "manualColumnCount"
  | "stableColumnCount"
  | "narrowMaxColumns"
  | "legibleCellSize"
> & {
  manualColumnCount: number | null;
  stableColumnCount: number | null;
  narrowMaxColumns: number | null;
  legibleCellSize: number | null;
} = {
  minCellSize: 40, // Reduced from 50px to allow fitting more rows on small screens
  maxCellSize: 200,
  widthPaddingRatio: 0.95,
  heightPaddingRatio: 0.92, // Conservative to account for all container padding and gaps
  heightSizingRowThreshold: 8, // Try to fit up to 8 rows (32 steps with 4 cols) before allowing scroll
  columnBreakpoint: 650,
  isSideBySideLayout: false,
  manualColumnCount: null,
  stableColumnCount: null,
  narrowMaxColumns: null,
  preferWidthSizingOnNarrow: false,
  allowFewStepOverflowOnNarrow: true,
  fitAllSteps: false,
  preferLongRows: false,
  legibleCellSize: null,
};

/**
 * Widest step-column count the fit-all search will consider. Matches the wide
 * layout table's ceiling; past it the +1 start column eats more width than the
 * extra column returns.
 */
const FIT_ALL_MAX_COLUMNS = 8;

export function calculateGridLayout(
  stepCount: number,
  containerWidth: number,
  containerHeight: number,
  _deviceDetector: DeviceDetector | null,
  config: GridSizingConfig = {}
): GridLayout {
  // Filter out undefined values from config to prevent overriding defaults with undefined
  const filteredConfig = Object.fromEntries(
    Object.entries(config).filter(([_, v]) => v !== undefined)
  );
  const sizing = { ...DEFAULT_SIZING, ...filteredConfig };

  // Mobile-adaptive sizing: on narrow screens with few pictographs, use width-based
  // sizing and a higher cell cap so pictographs are clearly visible. On mobile the
  // workspace container is short, so height-based sizing makes cells tiny. Width-based
  // sizing lets them fill the available space while the scroll container handles overflow.
  const isNarrowContainer =
    containerWidth > 0 && containerWidth < sizing.columnBreakpoint;
  const isMobileFewSteps =
    isNarrowContainer && stepCount <= 2 && sizing.allowFewStepOverflowOnNarrow;
  const stableWideColumnCount =
    containerWidth >= sizing.columnBreakpoint &&
    sizing.stableColumnCount !== null &&
    sizing.stableColumnCount > 0
      ? Math.max(1, Math.floor(sizing.stableColumnCount))
      : null;
  const fitSearch =
    sizing.fitAllSteps === true &&
    stepCount > 0 &&
    containerWidth > 0 &&
    containerHeight > 0
      ? findFitColumns()
      : null;
  // Fitting is worth having only while the cells stay legible. A pane too
  // small for the whole sequence at minCellSize gets the ordinary policy back:
  // big pictographs the reader scrolls, not sixteen unreadable dots. A phone
  // card offers 32px a cell — that is the fallback's case, not a fit.
  // A surface that names a legible size asks the same question at that size:
  // sixteen 48px dots in a short band are not a fit, they are the defect.
  const legibleCellSize =
    sizing.legibleCellSize !== null && sizing.legibleCellSize > 0
      ? sizing.legibleCellSize
      : null;
  const fitAllSteps =
    fitSearch !== null &&
    fitSearch.affordable >= Math.max(sizing.minCellSize, legibleCellSize ?? 0);
  const useWidthSizing =
    !fitAllSteps &&
    (stableWideColumnCount !== null ||
      isMobileFewSteps ||
      (isNarrowContainer && sizing.preferWidthSizingOnNarrow));
  // The start-placement-only cell may ignore its container height and overflow
  // into the scroller, but ONLY where that trade was designed: a narrow, short
  // container where height sizing would shrink the lone pictograph to nothing.
  // A wide desktop container reaching this path through stableColumnCount sized
  // the cell at 65% of a 1230px workspace — 759px inside a 497px wrapper, which
  // clipped the start pictograph and left the rest of the cell empty.
  const useUnboundedWidthSizing =
    !fitAllSteps &&
    (isMobileFewSteps ||
      (isNarrowContainer && sizing.preferWidthSizingOnNarrow));
  const narrowMaxColumns =
    isNarrowContainer &&
    sizing.narrowMaxColumns !== null &&
    sizing.narrowMaxColumns > 0
      ? Math.max(1, Math.floor(sizing.narrowMaxColumns))
      : null;
  if (isMobileFewSteps) {
    sizing.maxCellSize = Math.max(sizing.maxCellSize, 400);
  }

  // Handle edge case: no steps (just start placement)
  // This prevents division by zero and ensures proper single-cell sizing
  if (stepCount === 0) {
    // Single cell for start placement only
    let cellSize = sizing.maxCellSize;

    if (containerWidth > 0 && containerHeight > 0) {
      const availableWidth = containerWidth * sizing.widthPaddingRatio;
      const availableHeight = containerHeight * sizing.heightPaddingRatio;

      if (useUnboundedWidthSizing) {
        // Mobile: size by width only (65% of container), ignore height constraint.
        // The scroll container handles overflow if the cell is taller than the workspace.
        cellSize = Math.max(
          sizing.minCellSize,
          Math.floor(availableWidth * 0.65)
        );
      } else {
        cellSize = Math.max(
          sizing.minCellSize,
          Math.min(
            sizing.maxCellSize,
            Math.floor(Math.min(availableWidth, availableHeight))
          )
        );
      }
    }

    return {
      rows: 1,
      columns: 1,
      totalColumns: 1, // Just the start placement column
      cellSize,
      maxColumns: 1,
    };
  }

  /**
   * The size each axis can afford for a given step-column count, before any
   * min/max clamp. One owner for the gap and padding arithmetic so the fit
   * search and the sizing branches below can never drift apart.
   */
  function candidateGeometry(columns: number) {
    const rows = Math.ceil(stepCount / columns);
    const totalColumns = columns + 1; // +1 for start placement
    const gridGap = GRID_GAP;
    const scrollContainerPadding = SCROLL_CONTAINER_PADDING;
    const availableWidth =
      containerWidth * sizing.widthPaddingRatio -
      (totalColumns - 1) * gridGap -
      scrollContainerPadding;
    const availableHeight =
      containerHeight * sizing.heightPaddingRatio -
      (rows - 1) * gridGap -
      scrollContainerPadding;

    return {
      rows,
      totalColumns,
      maxCellWidth: availableWidth / totalColumns,
      maxCellHeight: availableHeight / rows,
      // The cell that shows `visibleRows` whole rows in the host's height.
      cellForRows: (visibleRows: number) =>
        (containerHeight * sizing.heightPaddingRatio -
          (visibleRows - 1) * gridGap -
          scrollContainerPadding) /
        visibleRows,
    };
  }

  /**
   * Hold a cell to the legible floor, and size a grid that scrolls so that
   * MIN_VISIBLE_ROWS whole rows show. The floor never exceeds what the width
   * affords: there the grid could only overflow sideways, which the scroll
   * wrapper clips.
   */
  function holdLegible(
    cellSize: number,
    geometry: ReturnType<typeof candidateGeometry>,
    stableRows: boolean
  ): number {
    if (legibleCellSize === null) return cellSize;
    const widthBound = Math.min(
      sizing.maxCellSize,
      Math.floor(geometry.maxCellWidth)
    );
    const floorCell = Math.max(
      sizing.minCellSize,
      Math.min(legibleCellSize, widthBound)
    );
    // A pinned column count promises that adding a row does not resize the
    // steps, so it always budgets for the full band, even with one row.
    const bandRows = stableRows
      ? MIN_VISIBLE_ROWS
      : Math.min(geometry.rows, MIN_VISIBLE_ROWS);
    const bandCell = Math.floor(geometry.cellForRows(bandRows));
    return Math.max(
      floorCell,
      Math.min(cellSize, Math.max(bandCell, floorCell))
    );
  }

  /**
   * The step-column count that shows every step at the largest cell the
   * container can afford. Pure geometry, so it can run before the sizing mode
   * is chosen — its verdict is what decides that mode.
   *
   * narrowMaxColumns deliberately does NOT cap this search. That cap exists to
   * stop width sizing from shrinking cells on a narrow screen; here the search
   * already maximizes cell size, so capping columns can only make them smaller
   * — on a 583x247 card it turned a 3x6 that fits into a scrolling 2x8.
   */
  function findFitColumns(): { columns: number; affordable: number } {
    // The affordable size is measured BEFORE minCellSize clamps it. Once the
    // pane is too small for the whole sequence every column count reports the
    // floor, and only the pre-clamp size still tells them apart. It has to: the
    // scroll wrapper hides horizontal overflow outright, so a layout that
    // spills sideways loses its last columns instead of gaining a scrollbar.
    const measure = (columns: number) => {
      const { rows, maxCellWidth, maxCellHeight } = candidateGeometry(columns);
      return {
        columns,
        rows,
        affordable: Math.min(maxCellWidth, maxCellHeight),
        // Empty step slots left in the last row. The start column is always
        // full — start placement first, then mandalas — so it does not count.
        emptySlots: columns * rows - stepCount,
      };
    };

    let best = measure(1);
    const columnCap = Math.min(stepCount, FIT_ALL_MAX_COLUMNS);
    for (let columns = 2; columns <= columnCap; columns++) {
      const candidate = measure(columns);
      // Size decides; a tie goes to the shortest grid, then to the one that
      // strands the fewest cells in its last row.
      const better =
        candidate.affordable > best.affordable ||
        (candidate.affordable === best.affordable &&
          (candidate.rows < best.rows ||
            (candidate.rows === best.rows &&
              candidate.emptySlots < best.emptySlots)));
      if (better) best = candidate;
    }
    return { columns: best.columns, affordable: best.affordable };
  }

  function calculateCandidate(
    maxColumns: number,
    { hold = true }: { hold?: boolean } = {}
  ): GridLayout {
    const columns = Math.min(stepCount, maxColumns);
    const geometry = candidateGeometry(columns);
    const { rows, totalColumns, maxCellWidth, maxCellHeight } = geometry;
    let cellSize = 160;

    if (containerWidth > 0 && containerHeight > 0) {
      if (fitAllSteps) {
        // Both dimensions bind, at any row count: the caller asked for the
        // whole sequence on screen, so the row budget never releases height.
        cellSize = Math.max(
          sizing.minCellSize,
          Math.min(
            sizing.maxCellSize,
            Math.floor(Math.min(maxCellWidth, maxCellHeight))
          )
        );
      } else if (useWidthSizing) {
        // A short mobile workspace may scroll. When readability owns the
        // sizing decision, use available width instead of crushing cells to
        // fit the workspace's shallow height.
        cellSize = Math.max(
          sizing.minCellSize,
          Math.min(sizing.maxCellSize, Math.floor(maxCellWidth))
        );
      } else if (rows <= sizing.heightSizingRowThreshold) {
        cellSize = Math.max(
          sizing.minCellSize,
          Math.min(
            sizing.maxCellSize,
            Math.floor(Math.min(maxCellWidth, maxCellHeight))
          )
        );
      } else {
        // Long sequences already need vertical scrolling, so width determines
        // their readable cell size.
        cellSize = Math.max(
          sizing.minCellSize,
          Math.min(sizing.maxCellSize, Math.floor(maxCellWidth))
        );
      }
      // The lone start card on a narrow screen overflows by design.
      if (hold && !fitAllSteps && !useUnboundedWidthSizing) {
        cellSize = holdLegible(
          cellSize,
          geometry,
          stableWideColumnCount !== null
        );
      }
    }

    return { rows, columns, totalColumns, cellSize, maxColumns };
  }

  if (sizing.manualColumnCount !== null && sizing.manualColumnCount > 0) {
    // Preserve explicit LOOP alignment unless the caller supplied a tighter
    // readability cap for a narrow workspace.
    const mobileCap = isNarrowContainer ? (narrowMaxColumns ?? 4) : 8;
    return calculateCandidate(Math.min(sizing.manualColumnCount, mobileCap));
  }

  if (fitAllSteps && fitSearch !== null) {
    return calculateCandidate(fitSearch.columns);
  }

  if (stableWideColumnCount !== null) {
    return calculateCandidate(stableWideColumnCount);
  }

  if (sizing.preferLongRows && !isNarrowContainer) {
    // Judged on the size the host affords, before the legible hold: a long
    // row is for steps that fit, not a reason to scroll.
    const longRowLayout = calculateCandidate(LONG_ROW_MAX_COLUMNS, {
      hold: false,
    });
    if (longRowLayout.cellSize >= LONG_ROW_MIN_CELL_SIZE) return longRowLayout;
  }

  const wideMaxColumns = Math.min(
    getMaxColumnsForBeatCount(
      stepCount,
      sizing.isSideBySideLayout,
      containerWidth
    ),
    narrowMaxColumns ?? Number.POSITIVE_INFINITY
  );
  const standardMaxColumns = Math.min(
    getStepFrameLayout(stepCount, false).columns,
    4,
    narrowMaxColumns ?? Number.POSITIVE_INFINITY
  );
  const standardLayout = calculateCandidate(standardMaxColumns);

  if (wideMaxColumns === standardMaxColumns) return standardLayout;

  const wideLayout = calculateCandidate(wideMaxColumns);

  // A wide portrait screen is not automatically a short workspace. Compare
  // the square size that each layout can actually fit so a tall 751x1203
  // viewport gets four large step columns instead of eight small ones.
  // Once the standard layout exceeds the fit-all row budget, keep the wide
  // table so long sequences do not gain avoidable scrolling.
  if (standardLayout.rows > sizing.heightSizingRowThreshold) return wideLayout;
  return wideLayout.cellSize >= standardLayout.cellSize
    ? wideLayout
    : standardLayout;
}

/**
 * Calculate grid position (row, column) for step index
 */
export function calculateStepPosition(
  stepIndex: number,
  columns: number
): { row: number; column: number } {
  const row = Math.floor(stepIndex / columns) + 1;
  const column = (stepIndex % columns) + 2; // +2 because start placement is column 1
  return { row, column };
}

/**
 * Which diagonal band a cell sits on: its zero-based row plus its zero-based
 * column, counted out from the grid's top-left cell.
 *
 * The step grid's generation reveal and the Create front door's Generate
 * preview both stagger their cells by this band, so the two waves are one.
 */
export function waveBandAt(row: number, column: number): number {
  return row + column;
}

/**
 * Which diagonal band a step's cell sits on, counted out from the start
 * placement.
 *
 * The generation reveal sweeps one front across the grid rather than filling a
 * list, so cells share a delay when they share a diagonal. Row plus column also
 * means the reveal's length tracks the diagonal (rows + columns) instead of the
 * step count: sixteen steps take one band longer than eight, not twice as long.
 *
 * The start placement occupies row 1, column 1, so it is band 0 and leads the
 * front without needing a case of its own.
 */
export function calculateStepWaveBand(
  stepIndex: number,
  columns: number
): number {
  const { row, column } = calculateStepPosition(stepIndex, columns);
  return waveBandAt(row - 1, column - 1);
}

/**
 * Keep a grid vertically centered while it fits, then pin it to the top once
 * it needs to scroll. Returning the offset as a number lets the workspace
 * animate between row counts instead of relying on non-animatable auto margins.
 */
export function calculateGridVerticalCenterOffset(
  containerHeight: number,
  rows: number,
  cellSize: number,
  verticalPadding: number
): number {
  const availableHeight = Math.max(0, containerHeight - verticalPadding);
  const gridHeight = Math.max(1, rows) * Math.max(0, cellSize);
  return Math.max(0, (availableHeight - gridHeight) / 2);
}

/**
 * Timeline row assignment - groups steps into rows based on duration capacity
 */
export interface TimelineRow {
  /** Index of this row (0-based) */
  rowIndex: number;
  /** Steps in this row with their original indices */
  steps: Array<{ stepIndex: number; duration: number }>;
  /** Total duration units in this row */
  totalDuration: number;
}

/**
 * Calculate timeline row assignments based on duration capacity.
 * Steps are placed left-to-right, wrapping to a new row when adding
 * the next step would exceed the row's capacity.
 *
 * Example with capacity=4:
 * - Steps with durations [1, 2, 1, 1, 1, 1, 1, 1]
 * - Row 1: [1, 2, 1] = 4 units
 * - Row 2: [1, 1, 1, 1] = 4 units
 * - Row 3: [1] = 1 unit
 *
 * @param steps - Array of step data with optional duration (defaults to 1)
 * @param rowCapacity - Maximum duration units per row (default: 4)
 * @param hasStartPlacement - Whether to include start placement in first row
 * @returns Array of row assignments
 */
export function calculateTimelineRows(
  steps: readonly { duration?: number }[],
  rowCapacity: number = 4,
  hasStartPlacement: boolean = false
): TimelineRow[] {
  const rows: TimelineRow[] = [];

  // Start placement takes 1 unit from first row if present
  let currentRow: TimelineRow = {
    rowIndex: 0,
    steps: [],
    totalDuration: hasStartPlacement ? 1 : 0,
  };

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const duration = step?.duration ?? 1;

    // Would adding this step exceed capacity?
    // Always add at least one step per row (handles edge case of step > capacity)
    if (
      currentRow.totalDuration + duration > rowCapacity &&
      currentRow.steps.length > 0
    ) {
      rows.push(currentRow);
      currentRow = {
        rowIndex: rows.length,
        steps: [],
        totalDuration: 0,
      };
    }

    currentRow.steps.push({ stepIndex: i, duration });
    currentRow.totalDuration += duration;
  }

  // Push final row if it has content
  if (currentRow.steps.length > 0 || (hasStartPlacement && rows.length === 0)) {
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Calculate timeline row assignments based on a fixed step count per row.
 * Unlike calculateTimelineRows (which packs by duration capacity), this
 * always places exactly `stepsPerRow` steps in each row. The last row
 * may have fewer if steps don't divide evenly.
 *
 * Use this when the layout table prescribes a column count and the
 * sequence has mixed durations (e.g., swing). The CSS flexbox handles
 * proportional sizing within each row.
 *
 * @param steps - Array of step data with optional duration
 * @param stepsPerRow - Exact number of steps to place in each row
 * @returns Array of row assignments with actual duration totals
 */
export function calculateTimelineRowsByBeatCount(
  steps: readonly { duration?: number }[],
  stepsPerRow: number
): TimelineRow[] {
  if (stepsPerRow <= 0) stepsPerRow = 1;
  const rows: TimelineRow[] = [];

  for (let i = 0; i < steps.length; i += stepsPerRow) {
    const rowSteps: Array<{ stepIndex: number; duration: number }> = [];
    let totalDuration = 0;

    for (let j = i; j < Math.min(i + stepsPerRow, steps.length); j++) {
      const duration = steps[j]?.duration ?? 1;
      rowSteps.push({ stepIndex: j, duration });
      totalDuration += duration;
    }

    rows.push({
      rowIndex: rows.length,
      steps: rowSteps,
      totalDuration,
    });
  }

  return rows;
}

/**
 * Calculate the width multiplier for a timeline cell.
 * Duration=1 gets 1x base width, duration=2 gets 2x, etc.
 * This ensures consistent sizing - all duration=1 steps are the same width
 * regardless of what row they're in.
 *
 * @param stepDuration - Duration of the step
 * @returns Width multiplier (e.g., 1, 1.5, 2, etc.)
 */
export function getTimelineWidthMultiplier(stepDuration: number): number {
  return stepDuration ?? 1;
}

/**
 * Calculate responsive horizontal padding for timeline mode.
 * Scales with container width to provide appropriate breathing room:
 * - Small mobile (~320px): 8px total (4px each side)
 * - Medium screens (~600px): ~16px total
 * - Large desktop (~1200px): ~32px total
 * - 4K screens (2000px+): 48px total (capped)
 *
 * @param containerWidth - Container width in pixels
 * @returns Total horizontal padding (both sides combined)
 */
export function calculateTimelinePadding(containerWidth: number): number {
  if (containerWidth <= 0) return 8;

  // Use ~2.5% of container width, clamped between 8px and 48px
  const percentage = 0.025;
  const calculated = Math.round(containerWidth * percentage);

  const MIN_PADDING = 8;
  const MAX_PADDING = 48;

  return Math.max(MIN_PADDING, Math.min(MAX_PADDING, calculated));
}

/**
 * Calculate the base unit size for timeline mode.
 * This ensures exactly `rowCapacity` duration units fit per row.
 *
 * Unlike grid mode which has a maxCellSize constraint, timeline mode
 * sizes cells to fill the available width proportionally. Each duration
 * unit gets an equal share of the row width.
 *
 * The 48px touch floor is honored only while it still FITS. A row that hands
 * every unit 48px when the container can't afford it is wider than
 * .scroll-wrapper, whose `overflow-x: hidden` eats the right-most columns
 * outright — there is no horizontal scroll to reach them. A 40-step LOOP
 * aligned 10-per-row lost five whole columns that way below ~570px. Shrinking
 * cells is recoverable; deleting them from the screen is not.
 *
 * @param containerWidth - Available width in pixels
 * @param rowCapacity - Duration units per row (default: 4)
 * @param minSize - Minimum cell size for touch targets (default: 48)
 * @returns Unit size in pixels
 */
export function calculateTimelineUnitSize(
  containerWidth: number,
  rowCapacity: number = 4,
  minSize: number = 48
): number {
  if (containerWidth <= 0) return minSize;

  // Account for gaps between cells (1px each)
  // Maximum gaps = rowCapacity - 1 (if row is full)
  const gaps = (rowCapacity - 1) * 1;

  // Account for responsive horizontal breathing room padding
  const padding = calculateTimelinePadding(containerWidth);
  const availableWidth = containerWidth - gaps - padding;

  // Calculate unit size to fit exactly rowCapacity units
  // No max constraint - timeline cells should fill the available width
  const calculatedSize = Math.floor(availableWidth / rowCapacity);

  // Apply the touch floor only when the row can still fit inside the
  // container at that size; otherwise fitting wins (see the note above).
  const floor = Math.min(minSize, Math.max(1, calculatedSize));

  return Math.max(floor, calculatedSize);
}

/**
 * Clamp a width-based timeline unit size so `rowCount` rows fit the container
 * height without scrolling. `rowCount` must count EVERY rendered cell row —
 * including the start-placement cell when the sequence has no steps yet, which
 * renders one row all by itself. Skipping that case is how a start-only
 * sequence got a width-sized tile taller than its wrapper on a Fold in
 * portrait.
 *
 * @param widthBased - Unit size derived from available width
 * @param containerHeight - Container height in pixels
 * @param rowCount - Rendered cell rows (steps rows, or 1 for start-only)
 * @param popReserve - Padding reserved per edge for the selection pop (default 16)
 * @param legibleSize - When set, the clamp never shrinks a cell below this,
 *   and extra rows scroll. The floor gives way to the width-based size, and to
 *   the size that still shows MIN_VISIBLE_ROWS whole rows, when either is
 *   smaller, so a short or narrow host shows two rows rather than one.
 * @returns Unit size clamped to fit, never below the 48px touch floor
 */
export function clampTimelineUnitSizeToHeight(
  widthBased: number,
  containerHeight: number,
  rowCount: number,
  popReserve: number = 16,
  legibleSize: number | null = null
): number {
  if (containerHeight <= 0 || rowCount <= 0) return widthBased;

  const gaps = (rowCount - 1) * 1;
  const padding = 8;
  const availableHeight = containerHeight - 2 * popReserve - gaps - padding;
  const heightBased = Math.floor(availableHeight / rowCount);
  // The touch floor never makes a cell wider than the width allows: rows that
  // don't fit the height scroll, but a row wider than .scroll-wrapper loses
  // its right-most cells, which nothing can scroll back into view.
  const floor = Math.min(TIMELINE_TOUCH_FLOOR, widthBased);
  const fitted = Math.max(floor, Math.min(widthBased, heightBased));
  if (!legibleSize) return fitted;

  const visibleRows = Math.min(rowCount, MIN_VISIBLE_ROWS);
  const visibleRowsBased = Math.floor(
    (containerHeight - 2 * popReserve - (visibleRows - 1) - padding) /
      visibleRows
  );
  return Math.max(fitted, Math.min(legibleSize, widthBased, visibleRowsBased));
}

/** The smallest cell a timeline row may give one beat while it can afford it. */
export const TIMELINE_TOUCH_FLOOR = 48;

/**
 * The widest row's length in beats: its steps' durations plus the start
 * column, never under 2 so a lone start tile isn't drawn huge. Every row is
 * sized by it, so a long step makes the cells smaller and never the row wider
 * than the host. Sizing a phone's rows by their cell count instead drew a 4x
 * step 420px wide on a 360px phone and pushed the next step off the screen
 * (Wren, 2026-11-15).
 */
export function timelineRowUnits(
  rows: readonly TimelineRow[],
  hasStart: boolean
): number {
  let widest = 0;
  for (const row of rows) widest = Math.max(widest, row.totalDuration);
  return Math.max(widest + (hasStart ? 1 : 0), 2);
}

/**
 * Rows for the Create workbench. They break by beat count (the LOOP repeat or
 * the layout's column count), so rows line up with the sequence. On a narrow
 * host a row holding a long step can need cells under the touch floor to fit;
 * then the rows are packed by time instead, `beatsPerRow` beats to a row, so a
 * long step starts a row of its own and the cells stay readable. A sequence of
 * one-beat steps comes out the same either way.
 */
export function calculateWorkbenchTimelineRows(params: {
  steps: readonly { duration?: number }[];
  beatsPerRow: number;
  hasStart: boolean;
  /** Host width minus the edge reserve on both sides. */
  sizingWidth: number;
  isNarrow: boolean;
  /** Steps in one repetition of a LOOP; each repetition starts its own row. */
  partLength?: number | null;
}): TimelineRow[] {
  const { steps, beatsPerRow, hasStart, sizingWidth, isNarrow, partLength } =
    params;
  const byBeats = rowsPerPart(steps, partLength, (part) =>
    calculateTimelineRowsByBeatCount(part, beatsPerRow)
  );
  if (!isNarrow || sizingWidth <= 0) return byBeats;

  const unit = calculateTimelineUnitSize(
    sizingWidth,
    timelineRowUnits(byBeats, hasStart),
    0
  );
  if (unit >= TIMELINE_TOUCH_FLOOR) return byBeats;
  // The start column rides in the first row without taking a beat, as it does
  // in the beat-count rows.
  return rowsPerPart(steps, partLength, (part) =>
    calculateTimelineRows(part, Math.max(1, beatsPerRow), false)
  );
}

/**
 * Lays out each repetition of a LOOP on its own, so no row holds the end of one
 * repetition and the beginning of the next. Without a part length the whole
 * list is one part.
 */
function rowsPerPart(
  steps: readonly { duration?: number }[],
  partLength: number | null | undefined,
  layOut: (part: readonly { duration?: number }[]) => TimelineRow[]
): TimelineRow[] {
  if (!partLength || partLength >= steps.length) return layOut(steps);
  const rows: TimelineRow[] = [];
  for (let from = 0; from < steps.length; from += partLength) {
    for (const row of layOut(steps.slice(from, from + partLength))) {
      rows.push({
        rowIndex: rows.length,
        totalDuration: row.totalDuration,
        steps: row.steps.map((step) => ({
          ...step,
          stepIndex: step.stepIndex + from,
        })),
      });
    }
  }
  return rows;
}

/**
 * The smallest unit the Create workspace will shrink to so a whole sequence
 * shows without scrolling. Below it the grid keeps legible cells and scrolls.
 */
export const TIMELINE_FIT_MIN_UNIT = 60;

/**
 * A row twice as long is taken only when its cells come out this much larger;
 * otherwise the requested row length wins, since it fills the host's height.
 */
export const WIDER_ROW_GAIN = 1.1;

/**
 * Lays out a Create timeline so every row fits the host, shrinking cells
 * below the legible size rather than hiding rows under the rail. Tries the
 * requested beats per row and, on a wide host, twice that (still aligned with
 * a LOOP repeat), and keeps whichever gives the larger cell. Holding cells at
 * the legible 94px left a 16-step sequence's fourth row out of sight on the
 * unfolded Fold (2026-11-03).
 *
 * Returns null when no layout fits at the floor or larger; the caller then
 * keeps legible cells and scrolls.
 */
export function fitTimelineRows(params: {
  steps: readonly { duration?: number }[];
  beatsPerRow: number;
  /** Host width minus the edge reserve on both sides. */
  sizingWidth: number;
  containerHeight: number;
  popReserve: number;
  hasStart: boolean;
  /** A narrow host never doubles its rows, and packs them by time when a long
   *  step would otherwise need cells under the touch floor. */
  isNarrow: boolean;
  /** For a card nobody can scroll or edit: the whole sequence matters more than
   *  the cell size, so there is no floor, and longer rows are tried even on a
   *  narrow host. */
  shrinkToFit?: boolean;
  /** Steps in one repetition of a LOOP; each repetition starts its own row. */
  partLength?: number | null;
  /** The smallest cell that still counts as a fit; TIMELINE_FIT_MIN_UNIT
   *  unless the host has a reason to show every step smaller. */
  minUnit?: number;
  /** Rows may also hold half as many beats. For a LOOP whose repeat is one
   *  step, the same drawing over and over, so no row break cuts a repeat:
   *  a four-count sits two by two when that draws it bigger than one row of
   *  four (Austen, 2026-12-05). */
  fewerPerRow?: boolean;
}): { beatsPerRow: number; rows: TimelineRow[]; unitSize: number } | null {
  const {
    steps,
    beatsPerRow,
    sizingWidth,
    containerHeight,
    popReserve,
    hasStart,
    isNarrow,
    shrinkToFit = false,
    partLength = null,
    minUnit: fitFloor = TIMELINE_FIT_MIN_UNIT,
    fewerPerRow = false,
  } = params;
  if (containerHeight <= 0 || sizingWidth <= 0 || beatsPerRow <= 0) {
    return null;
  }

  const start = hasStart ? 1 : 0;
  const candidates = [beatsPerRow];
  if (shrinkToFit) {
    for (let beats = beatsPerRow; steps.length > beats; beats *= 2) {
      candidates.push(beats * 2);
    }
  } else if (!isNarrow && steps.length > beatsPerRow) {
    candidates.push(beatsPerRow * 2);
  }
  if (fewerPerRow) {
    for (let beats = beatsPerRow / 2; Number.isInteger(beats) && beats >= 2; beats /= 2) {
      candidates.push(beats);
    }
  }
  const minUnit = shrinkToFit ? 1 : fitFloor;

  let best: {
    beatsPerRow: number;
    rows: TimelineRow[];
    unitSize: number;
  } | null = null;
  for (const beats of candidates) {
    // The save card nobody edits keeps its beat-count rows and just shrinks.
    const rows = calculateWorkbenchTimelineRows({
      steps,
      beatsPerRow: beats,
      hasStart,
      sizingWidth,
      isNarrow: isNarrow && !shrinkToFit,
      partLength,
    });
    const rowCount = Math.max(rows.length, start);
    if (rowCount === 0) continue;

    const units = timelineRowUnits(rows, hasStart);
    const widthBased = calculateTimelineUnitSize(
      sizingWidth,
      units,
      shrinkToFit ? 0 : undefined
    );

    const heightBased = Math.floor(
      (containerHeight - 2 * popReserve - (rowCount - 1) - 8) / rowCount
    );
    const unitSize = Math.min(widthBased, heightBased);
    if (unitSize < minUnit) continue;
    if (!best || unitSize > best.unitSize * WIDER_ROW_GAIN) {
      best = { beatsPerRow: beats, rows, unitSize };
    }
  }
  return best;
}

/**
 * The host height a legible step grid needs to show `rows` whole rows
 * (MIN_VISIBLE_ROWS by default), so a split can give the workspace that much
 * before anything else.
 *
 * The Create workspace lays its steps out as timeline rows, so this inverts
 * calculateTimelineUnitSize and clampTimelineUnitSizeToHeight for a full row
 * of `units` cells (four steps plus the start column by default). The cell is
 * the legible size, or less when the width cannot afford it. `edgeReserve` is
 * the host's padding on each side (StepGrid's workbench reserves 16px).
 */
export function legibleGridHostHeight(params: {
  hostWidth: number;
  legibleCellSize: number;
  edgeReserve: number;
  units?: number;
  rows?: number;
}): number {
  const {
    hostWidth,
    legibleCellSize,
    edgeReserve,
    units = 5,
    rows = MIN_VISIBLE_ROWS,
  } = params;
  const sizingWidth = Math.max(0, hostWidth - 2 * edgeReserve);
  const cell = Math.min(
    legibleCellSize,
    calculateTimelineUnitSize(sizingWidth, units)
  );
  return (
    rows * cell +
    (rows - 1) * GRID_GAP +
    SCROLL_CONTAINER_PADDING +
    2 * edgeReserve
  );
}
