/**
 * Option Picker State
 *
 * Factory function for creating option picker reactive state.
 * Follows the same pattern as the simplified start placement picker.
 */

import type { GridMode } from "#lib/shared/pictograph/grid/domain/enums/grid-enums.js";
import type { PictographData } from "#lib/shared/pictograph/shared/domain/models/pictograph-data.js";
import type {
  OptionPickerState,
  SortMethod,
} from "../domain/option-picker-types";
import type { OptionFilter } from "#lib/features/create/construct/option-picker/services/option-filter.js";
import type { OptionLoader } from "#lib/features/create/construct/option-picker/services/option-loader.js";
import type { OptionSorter } from "#lib/features/create/construct/option-picker/services/option-sorter.js";

export interface OptionPickerStateConfig {
  optionLoader: OptionLoader;
  filterService: OptionFilter;
  optionSorter: OptionSorter;
  /**
   * Optional post-filter applied to the visible options (after continuity
   * filtering, before sorting). Used to hide moves that are illegal for the
   * active prop (poi). Defaults to the identity, so behavior is unchanged when
   * not provided.
   */
  poiFilter?: (
    options: readonly PictographData[],
    previous: PictographData | null
  ) => PictographData[];
}

export function createOptionPickerState(config: OptionPickerStateConfig) {
  const { optionLoader, filterService, optionSorter } = config;
  const poiFilter = config.poiFilter ?? ((opts: readonly PictographData[]) => [...opts]);

  // Core reactive state
  let state = $state<OptionPickerState>("idle");
  let options = $state<PictographData[]>([]);
  let error = $state<string | null>(null);
  // The picker always lists options in letter order; nothing switches it.
  const sortMethod: SortMethod = "type";
  let lastSequenceId = $state<string | null>(null); // Track last loaded sequence
  let currentSequence = $state<PictographData[]>([]); // Track current sequence for reversal context

  // Continuation reordering state - tracks where the user last clicked
  // so the continuation option can be placed at the same grid slot
  let lastClickedSlot = $state<{
    typeSection: string;
    slotIndex: number;
  } | null>(null);


  function getMotionFingerprint(
    m:
      | {
          startLocation?: string;
          endLocation?: string;
          startOrientation?: string;
          endOrientation?: string;
          motionType?: string;
          rotationDirection?: string;
          turns?: number | string;
        }
      | undefined
      | null
  ): string {
    if (!m) return "x";
    return `${m.startLocation}.${m.endLocation}.${m.startOrientation}.${m.endOrientation}.${m.motionType}.${m.rotationDirection}.${m.turns}`;
  }

  function createSequenceId(
    sequence: PictographData[],
    gridMode: GridMode
  ): string {
    if (sequence.length === 0) return `empty-${gridMode}`;
    const first = sequence[0];
    const last = sequence[sequence.length - 1];
    return [
      sequence.length,
      first?.startPlacement ?? "x",
      getMotionFingerprint(first?.motions?.left),
      getMotionFingerprint(first?.motions?.right),
      last?.endPlacement ?? "x",
      getMotionFingerprint(last?.motions?.left),
      getMotionFingerprint(last?.motions?.right),
      gridMode,
    ].join("|");
  }

  // Simplified filter state - just continuous vs all
  let isContinuousOnly = $state(false);

  // Computed state
  const hasOptions = $derived(() => options.length > 0);

  const filteredOptions = $derived(() => {
    if (!hasOptions()) {
      return [];
    }

    let filteredResults = [...options];

    // Apply continuity filter if enabled
    // Only apply when we have at least 2 steps (start placement + 1 actual beat)
    // With just a start placement, there's no rotation context to compare against
    if (isContinuousOnly && currentSequence.length >= 2) {
      const continuousFilter = {
        continuous: true,
        "1-reversal": false,
        "2-reversals": false,
      };
      filteredResults = filterService.applyReversalFiltering(
        filteredResults,
        continuousFilter,
        currentSequence
      );
    }

    // Hide moves the active prop (poi) can't legally do. Identity for non-poi
    // props or when the gate is off.
    filteredResults = poiFilter(filteredResults, currentSequence.at(-1) ?? null);

    // Apply sorting
    if (sortMethod) {
      filteredResults = optionSorter.applySorting(filteredResults, sortMethod);
    }

    return filteredResults;
  });

  // Actions
  async function loadOptions(sequence: PictographData[], gridMode: GridMode) {
    if (state === "loading") {
      return; // Prevent concurrent loads
    }

    // Create a sequence ID that includes end placement and orientations
    // This ensures the option picker refreshes when transforms change placements
    const sequenceId = createSequenceId(sequence, gridMode);

    if (lastSequenceId === sequenceId) {
      if (sequence.length !== currentSequence.length) {
        currentSequence = sequence;
      }
      return;
    }

    state = "loading";
    error = null;
    lastSequenceId = sequenceId;
    currentSequence = sequence; // Store sequence for reversal filtering context

    try {
      const newOptions = await optionLoader.loadOptions(sequence, gridMode);
      options = newOptions;
      state = "ready";
    } catch (err) {
      console.error("Failed to load options:", err);
      error = err instanceof Error ? err.message : "Failed to load options";
      state = "error";
      options = [];
      // Allow a retry of the same sequence — otherwise loadOptions would
      // early-return on the matching sequence ID and the error would be sticky.
      lastSequenceId = null;
    }
  }

  function recordClickSlot(typeSection: string, slotIndex: number) {
    lastClickedSlot = { typeSection, slotIndex };
  }

  function setContinuousOnly(value: boolean) {
    // Force state update to trigger derived recomputation
    isContinuousOnly = value;
    if (!value) {
      lastClickedSlot = null;
    }
  }

  function clearError() {
    error = null;
    if (state === "error") {
      state = "ready";
    }
  }

  function reset() {
    // Back to pre-load: options are cleared and nothing is in flight, so this
    // is "nothing fetched yet", not "a load found nothing".
    state = "idle";
    options = [];
    error = null;
    lastSequenceId = null;
    // Do NOT reset isContinuousOnly - it's a persisted user preference
    currentSequence = [];
    lastClickedSlot = null;
  }

  // Return the state interface
  return {
    // State getters
    get state() {
      return state;
    },
    get error() {
      return error;
    },
    get lastClickedSlot() {
      return lastClickedSlot;
    },

    // Computed getters
    get filteredOptions() {
      return filteredOptions();
    },

    // Actions
    loadOptions,
    setContinuousOnly,
    recordClickSlot,
    clearError,
    reset,
  };
}
