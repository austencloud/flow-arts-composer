/**
 * createBrowseEngine — Headless Browse State Machine
 *
 * Replaces three separate state files with a single reactive engine:
 * - browse-state-factory.svelte.ts (filtering, sorting, sections, favorites, cache)
 * - grid-zoom-state.svelte.ts (column count, breakpoints)
 * - sequence-source-state.svelte.ts (community/my-library toggle, auth guard)
 *
 * Pure TypeScript + Svelte 5 runes. No DOM, no components.
 * Calls existing singleton services internally.
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import type {
  BrowseEngine,
  BrowseEngineConfig,
  ActiveFilter,
  SequenceSource,
  PersistedEngineState,
  SectionGroupBy,
} from "./types";

import { BrowseFilterType } from "#lib/shared/persistence/domain/enums/filtering-enums.js";
import type { BrowseFilterValue } from "#lib/shared/persistence/domain/types/filtering-types.js";
import { resolveInitialSort } from "#lib/shared/browse/engine/resolve-initial-sort.js";
import { resolvePersistedFilterType } from "#lib/shared/browse/services/legacy-filter-type-aliases.js";
import { BrowseSortMethod } from "#lib/shared/browse/domain/enums/browse-enums.js";
import {
  DEFAULT_BROWSE_VIEW_MODE,
  normalizeBrowseViewMode,
  type BrowseViewMode,
} from "#lib/shared/browse/domain/browse-view-mode.js";
import type {
  SectionConfig,
  SequenceSection,
} from "#lib/shared/browse/domain/models/browse-models.js";

import { LOOPComponent } from "#lib/shared/foundation/domain/models/generation/generate-models.js";
import type { LOOPType } from "#lib/shared/foundation/domain/models/generation/circular-models.js";
import { parseLoopComponents } from "#lib/shared/create/services/loop-type-utils.js";
import { detectRotationPeriod } from "#lib/shared/create/domain/detect-rotation-period.js";
import { getBrowseLoader } from "#lib/shared/browse/get-browse-loader.js";
import { networkStatusState } from "#lib/shared/offline/state/network-status-state.svelte.js";
import {
  applyFilter as applyBrowseFilter,
  getSequenceMaxTurn,
} from "#lib/shared/browse/services/browse-filter.js";
import {
  applyFilters as applyMultiFilters,
  getFilteredCount as getMultiFilteredCount,
  getFacetPool as getMultiFacetPool,
  OR_STACKING_TYPES,
  CONNECTIVE_STACKING_TYPES,
  type FilterConnective,
} from "#lib/shared/browse/services/multi-filter.js";
import {
  offeredLevels,
  resolveDifficultyLevel,
  sortSequences as browseSortSequences,
} from "#lib/shared/browse/services/browse-sorter.js";
import { withLibraryBrowseDate } from "#lib/shared/browse/services/browse-date.js";
import { mandalaIndex } from "#lib/shared/browse/services/mandala-index.svelte.js";
import {
  mandalaClimb,
  mandalaFamiliesSettled,
  mandalaIndexSettled,
} from "#lib/shared/browse/services/mandala-climb.svelte.js";
import { parseMandalaLevelValue } from "#lib/shared/browse/services/sequence-density.js";
import { untrack } from "svelte";
import { organizeSections as organizeBrowseSections } from "#lib/shared/browse/services/browse-section-manager.js";
import { toggleFavorite as doToggleFavorite } from "#lib/shared/library/services/collection-manager.js";
import { getLibraryRepository } from "#lib/shared/library/get-library-repository.js";
import { getLibraryPageLoader } from "#lib/shared/browse/get-library-page-loader.js";
import { getSavedSequenceIds } from "#lib/shared/library/services/saved-sequence-ledger.js";

import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
import { isPreviewReadOnly } from "#lib/shared/debug/state/user-preview-state.svelte.js";
import { settingsService } from "#lib/shared/settings/state/settings-state.svelte.js";
import {
  onLibraryMutated,
  onLibrarySequenceAdded,
} from "#lib/shared/library/library-events.js";
import { toast } from "#lib/shared/toast/state/toast-state.svelte.js";
import { noteServiceFailure } from "#lib/shared/offline/state/service-outage-state.svelte.js";
import {
  MIN_COLUMNS as MIN_COLUMNS_DEFAULT,
  getMaxColumnsForWidth,
  getDefaultColumnsForWidth,
  getWidthBucketKey,
  clampColumnsToWidth,
} from "#lib/shared/browse/services/grid-column-breakpoints.js";

/** A catalogue read in full this recently is reused instead of re-read. */
export const FRESH_CATALOG_MAX_AGE_MS = 5 * 60 * 1000;

// Helpers

function deduplicateById(sequences: SequenceData[]): SequenceData[] {
  const seen = new Set<string>();
  return sequences.filter((seq) => {
    if (seen.has(seq.id)) return false;
    seen.add(seq.id);
    return true;
  });
}

function sameViewMode(a: BrowseViewMode, b: BrowseViewMode): boolean {
  return (
    a.subject === b.subject &&
    a.granularity === b.granularity &&
    a.hand === b.hand
  );
}

/** Filter labels are presentation copy, not durable user data. Normalize old
 * persisted labels on read so retired wording cannot survive indefinitely in
 * rule chips after the underlying meaning has changed. */
function currentFilterLabel(filter: ActiveFilter): string {
  if (filter.type === BrowseFilterType.PERFORMANCE_AVAILABILITY) {
    if (filter.value === "has-public-performance") {
      return "With a public performance";
    }
    if (filter.value === "no-public-performance") {
      return "Without a public performance";
    }
  }
  if (filter.type === BrowseFilterType.RECENT_PERFORMANCE) {
    return "Recently performed";
  }
  return filter.label;
}

// Persistence

/** Rebuilds a persisted filter's map key when it embeds the old type
 * string — either bare (`String(type)`, the one-per-type scheme) or
 * stacked (`${type}:${value}`, e.g. OR_STACKING_TYPES). Falls back to the
 * original key if it doesn't recognizably embed `storedType`. */
function rekeyMigratedFilter(
  key: string,
  storedType: string,
  migratedType: BrowseFilterType,
  value: BrowseFilterValue
): string {
  if (key === storedType) return String(migratedType);
  if (key.startsWith(`${storedType}:`))
    return `${migratedType}:${String(value)}`;
  return key;
}

/** Drops persisted filter entries whose type no longer exists, and rewrites
 * entries whose type was renamed (see legacy-filter-type-aliases.ts) onto the
 * current FilterType, rebuilding the map key to match. Runs once, here, so
 * every reader of `persisted.activeFilters` (buildInitialFilters,
 * buildInitialConnectives) sees already-current data. */
function migratePersistedFilters(
  entries: Array<[string, ActiveFilter]>
): Array<[string, ActiveFilter]> {
  const migrated: Array<[string, ActiveFilter]> = [];
  for (const [key, filter] of entries) {
    const storedType = String(filter.type);
    const type = resolvePersistedFilterType(storedType);
    if (!type) continue;
    const migratedKey =
      type === storedType
        ? key
        : rekeyMigratedFilter(key, storedType, type, filter.value);
    migrated.push([
      migratedKey,
      type === filter.type ? filter : { ...filter, type },
    ]);
  }
  return migrated;
}

function loadPersisted(key: string | null): PersistedEngineState | null {
  if (!key) return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const state = JSON.parse(raw) as PersistedEngineState;
    if (state.activeFilters) {
      state.activeFilters = migratePersistedFilters(state.activeFilters);
    }
    return state;
  } catch {
    return null;
  }
}

function persist(key: string | null, state: PersistedEngineState): void {
  if (!key) return;
  try {
    localStorage.setItem(key, JSON.stringify(state));
  } catch {
    // Ignore storage errors (quota, SSR, etc.)
  }
}

// Factory

export function createBrowseEngine(config: BrowseEngineConfig): BrowseEngine {
  // --- Services (singleton factories) ---
  const loaderService = getBrowseLoader();

  const persisted = loadPersisted(config.persistKey);
  const minColumns = config.minColumns ?? MIN_COLUMNS_DEFAULT;

  const lockedFilters = new Map<string, ActiveFilter>();
  if (config.constraints) {
    for (const c of config.constraints) {
      lockedFilters.set(String(c.type), {
        type: c.type,
        value: c.value,
        label: c.label,
        chipColor: "var(--theme-accent)",
        locked: true,
      });
    }
  }

  // --- Merge persisted user filters with locked filters ---
  function buildInitialFilters(): Map<string, ActiveFilter> {
    const merged = new Map<string, ActiveFilter>(lockedFilters);
    if (persisted?.activeFilters) {
      for (const [key, filter] of persisted.activeFilters) {
        // Don't let persisted user filters overwrite locked constraints
        if (!merged.has(key)) {
          merged.set(key, {
            ...filter,
            label: currentFilterLabel(filter),
            locked: false,
          });
        }
      }
    }
    return merged;
  }

  let isLoading = $state(false);
  let isLoadingMore = $state(false);
  let loadMoreError = $state<string | null>(null);
  let libraryComplete = $state(!config.progressiveLibrary);
  let error = $state<string | null>(null);
  // A persisted source the config no longer offers (e.g. the gallery dropped
  // its toggle) would strand the user in a scope they can't leave — sanitize
  // back to the configured initial source.
  const allowedSources = config.sources ?? ["community", "my-library"];
  const restoredSource =
    persisted?.source && allowedSources.includes(persisted.source)
      ? persisted.source
      : undefined;
  let source = $state<SequenceSource>(
    restoredSource ?? config.initialSource ?? "community"
  );
  let allSequences = $state<SequenceData[]>([]);
  let sectionsReady = $state(false);

  const restoredSort = resolveInitialSort(persisted, {
    sort: config.initialSort,
    direction: config.initialSortDirection,
  });
  let sortMethod = $state<BrowseSortMethod>(restoredSort.method);
  let sortDirection = $state<"asc" | "desc">(restoredSort.direction);
  // True once the visitor picks an order themselves. Persisted, so a later
  // change of the host's default never overrides a real choice.
  let sortChosen = $state(restoredSort.chosen);

  let activeFilters = $state<Map<string, ActiveFilter>>(buildInitialFilters());

  // Match any / all per connective-bearing category. Stored choices win; a
  // restored session with ≥2 stacked entries of a type and no stored choice
  // predates connectives, where stacking meant "all" — keep its meaning.
  // Otherwise default "any": stacking widens unless the user opts into "all".
  function buildInitialConnectives(): Record<string, FilterConnective> {
    const initial: Record<string, FilterConnective> = {};
    for (const type of CONNECTIVE_STACKING_TYPES) {
      const key = String(type);
      const stored = persisted?.connectives?.[key];
      if (stored === "any" || stored === "all") {
        initial[key] = stored;
        continue;
      }
      let entries = 0;
      for (const [, f] of persisted?.activeFilters ?? []) {
        if (String(f.type) === key) entries++;
      }
      initial[key] = entries >= 2 ? "all" : "any";
    }
    return initial;
  }

  let connectives = $state<Record<string, FilterConnective>>(
    buildInitialConnectives()
  );

  // View mode (compositional browsing)
  let _viewMode = $state<BrowseViewMode>(
    persisted?.viewMode
      ? normalizeBrowseViewMode(persisted.viewMode)
      : { ...DEFAULT_BROWSE_VIEW_MODE }
  );

  // Search state
  let _searchQuery = $state("");

  // Section state
  let _sectionsEnabled = $state(config.sections ?? false);
  // Manual section-grouping override. When null (the default), grouping follows
  // the active sort method so the left section index always reflects the chosen
  // sort. A non-null value pins grouping regardless of sort. `config.defaultSectionGroupBy`
  // seeds the override only when a host explicitly wants to pin a grouping.
  let _sectionGroupByOverride = $state<SectionGroupBy | null>(
    config.defaultSectionGroupBy ?? null
  );

  // Layout state.
  // Density is scoped per width BUCKET (see getWidthBucketKey): a pinch made on
  // a phone stores a phone choice and must never pin a desktop at 2 huge
  // columns. The old global gridZoomLevel/gridColumnsExplicit pair did exactly
  // that and is no longer read — widths without a stored choice auto-adapt to
  // the bucket default (dense on 4K, readable on phones).
  // config.initialColumns pins the count entirely (test harnesses).
  const columnsPinned = config.initialColumns !== undefined;
  // Seed value: pinned count, else last persisted session count, else the min
  // until the first width measurement adapts it.
  let columns = $state<number>(
    config.initialColumns ?? persisted?.columns ?? MIN_COLUMNS_DEFAULT
  );
  let containerWidth = $state(0);
  let isTransitioning = $state(false);
  let transitionTimeout: ReturnType<typeof setTimeout> | null = null;

  // Library cache (per-source + per-user, avoids Firestore round-trip on tab
  // switch without ever carrying one account's rows into another preview).
  let libraryCache: SequenceData[] | null = null;
  let libraryCacheUserId: string | null = null;
  let unsubscribeLibraryPages: (() => void) | null = null;
  // Every async producer of allSequences shares one revision. Source changes,
  // host-owned pools, and teardown invalidate older work before it can publish.
  let poolLoadRevision = 0;
  // Host extras (the canonical T&D alphabet) arrive after the main community
  // pool; `extrasPending` is true from the request until it lands or fails.
  let extrasRequest = 0;
  let extrasPending = $state(false);
  let initialized = false;
  let lastEffectiveUserId = authState.effectiveUserId;
  let lastFullAccount = authState.isFullAccount;

  // --- Derived: filtering + sorting pipeline ---

  const searchedPool = $derived.by(() =>
    _searchQuery.trim()
      ? applyBrowseFilter(
          allSequences,
          BrowseFilterType.CONTAINS_LETTERS,
          _searchQuery
        )
      : allSequences
  );

  const hasMandalaFilter = $derived.by(() => {
    for (const f of activeFilters.values()) {
      if (f.type === BrowseFilterType.MANDALA) return true;
    }
    return false;
  });

  // A Mandala filter matches by measured shape, so it can only answer once
  // the mandala index has measured this pool; a family value also waits for
  // the climb to build families from it, a level value does not. Until it
  // first answers, the results read as loading. After that the last answer
  // holds while a later stage of the pool is measured, so the grid does not
  // drop back to a skeleton.
  const mandalaNeedsFamilies = $derived.by(() => {
    for (const f of activeFilters.values()) {
      if (f.type === BrowseFilterType.MANDALA && parseMandalaLevelValue(f.value) === null) {
        return true;
      }
    }
    return false;
  });
  const mandalaSettled = $derived(
    hasMandalaFilter &&
      sectionsReady &&
      (mandalaNeedsFamilies
        ? mandalaFamiliesSettled(mandalaIndex, mandalaClimb, allSequences)
        : mandalaIndexSettled(mandalaIndex, allSequences))
  );
  // The pool is complete once nothing more is on its way: the load is over,
  // no further library page is loading, and the community extras have landed
  // or failed. Each of those ends on its own, also on an error or offline.
  const poolComplete = $derived(
    !isLoading &&
      !isLoadingMore &&
      !(source === "community" && extrasPending)
  );
  // The source the filter last settled for on a complete pool; a new source
  // starts over. Waiting for the complete pool keeps a partial stage (7 of a
  // family of 13, or none of a family only the extras hold) from reading as
  // the answer.
  let mandalaSettledSource = $state<SequenceSource | null>(null);
  const mandalaResolving = $derived(
    hasMandalaFilter &&
      sectionsReady &&
      !error &&
      mandalaSettledSource !== source &&
      !(mandalaSettled && poolComplete)
  );

  const filteredAndSorted = $derived.by(() => {
    let result = searchedPool;

    if (activeFilters.size > 0) {
      // applyFilters is generic over `T extends ActiveFilter`, so the engine's
      // richer ActiveFilter (with `locked`) passes structurally — no cast needed.
      result = applyMultiFilters(result, activeFilters, connectives);
    }

    const sorted = browseSortSequences(result, sortMethod);
    if (sortDirection === "desc") {
      sorted.reverse();
    }
    if (mandalaNeedsFamilies) {
      // A family mixes easy and hard sequences, so its results read easiest
      // first whatever the sort; a Mandala level keeps the chosen sort.
      // Stable, so the sort and its direction still order each level.
      sorted.sort((a, b) => resolveDifficultyLevel(a) - resolveDifficultyLevel(b));
    }
    return sorted;
  });

  // --- Derived: sections ---

  // Sort method → section grouping. Keeps the left section index in lockstep
  // with the toolbar sort: sorting by Level buckets into one section per level,
  // by Date into date sections, by Length into length sections, A–Z into one
  // section per letter. Each groups by one thing; same-length cards sit
  // together inside a section (browse-section-manager).
  const SORT_TO_SECTION_GROUP: Record<BrowseSortMethod, SectionGroupBy> = {
    [BrowseSortMethod.ALPHABETICAL]: "letter",
    [BrowseSortMethod.DATE_ADDED]: "date",
    [BrowseSortMethod.DIFFICULTY_LEVEL]: "level",
    [BrowseSortMethod.SEQUENCE_LENGTH]: "length",
    [BrowseSortMethod.DENSITY]: "density",
    [BrowseSortMethod.AUTHOR]: "author",
    [BrowseSortMethod.POPULARITY]: "letter",
    // Today's mix is one flat wall: no letter or other sections.
    [BrowseSortMethod.TODAYS_MIX]: "none",
    // Curated has no natural section; letter sections keep the index useful,
    // which is what the missing-key fallback below always resolved to anyway.
    [BrowseSortMethod.CURATED]: "letter",
  };

  const effectiveSectionGroupBy = $derived.by((): SectionGroupBy => {
    if (_sectionGroupByOverride) return _sectionGroupByOverride;
    // A Mandala family is small: one section per level keeps its cards
    // together instead of scattering them over letter and length rows. A
    // Mandala level holds hundreds, so it keeps the sort's sections.
    let groupBy: SectionGroupBy = mandalaNeedsFamilies
      ? "level"
      : (SORT_TO_SECTION_GROUP[sortMethod] ?? "letter");
    // Hands mode has no letter/difficulty semantics — fall back to length.
    if (
      _viewMode.subject === "hands" &&
      (groupBy === "letter" ||
        groupBy === "difficulty" ||
        (groupBy === "level" && !mandalaNeedsFamilies))
    ) {
      groupBy = "length";
    }
    return groupBy;
  });

  const sections = $derived.by((): SequenceSection[] => {
    if (!_sectionsEnabled || !sectionsReady) return [];
    const sectionConfig: SectionConfig = {
      groupBy: effectiveSectionGroupBy,
      sortMethod,
      showEmptySections: false,
      expandedSections: new Set<string>(),
    };
    return organizeBrowseSections(filteredAndSorted, sectionConfig);
  });

  // --- Derived: filter metadata ---

  const userFilterCount = $derived.by(() => {
    let count = 0;
    for (const f of activeFilters.values()) {
      if (!f.locked) count++;
    }
    return count;
  });

  const hasActiveFilters = $derived(userFilterCount > 0);

  const allFilterChips = $derived.by(() => {
    // Attach each filter's map key — chips dismiss by key, and loop-component
    // filters use composite keys so several can be active at once.
    return Array.from(activeFilters, ([key, f]) => ({ ...f, key }));
  });

  const availableLengths = $derived.by(() => {
    const lengths = new Set<number>();
    for (const seq of allSequences) {
      const len = seq.sequenceLength ?? seq.steps?.length ?? 0;
      if (len > 0) lengths.add(len);
    }
    return Array.from(lengths).sort((a, b) => a - b);
  });

  const availableLevels = $derived(offeredLevels(allSequences));

  const availableMaxTurnIntensities = $derived.by(() => {
    const ceilings = new Set<number>();
    for (const seq of allSequences) {
      const m = getSequenceMaxTurn(seq);
      if (m > 0) ceilings.add(m);
    }
    return Array.from(ceilings).sort((a, b) => a - b);
  });

  const loopTypeCounts = $derived.by(() => {
    const counts: Record<string, number> = {};
    let circularCount = 0;
    const total = allSequences.length;

    // Per-component counters
    let rotatedHalvedCount = 0;
    let rotatedQuarteredCount = 0;
    const componentCounts = new Map<LOOPComponent, number>();

    for (const seq of allSequences) {
      if (seq.isCircular) {
        circularCount++;
        if (seq.loopType) {
          counts[seq.loopType] = (counts[seq.loopType] ?? 0) + 1;
        }
      }

      const comps: readonly LOOPComponent[] = seq.components?.length
        ? seq.components
        : seq.loopType
          ? Array.from(parseLoopComponents(seq.loopType as LOOPType))
          : [];

      for (const comp of comps) {
        componentCounts.set(comp, (componentCounts.get(comp) ?? 0) + 1);
      }
      if (comps.includes(LOOPComponent.ROTATED)) {
        const period =
          seq.period ??
          (seq.steps?.length ? detectRotationPeriod(seq.id, seq.steps) : 2);
        // Match filterByLOOPComponent exactly: halved = period <= 2,
        // quartered = period === 4. Anomalous stored periods (3, 5+)
        // match neither filter, so they must count in neither bucket.
        if (period === 4) {
          rotatedQuarteredCount++;
        } else if (period <= 2) {
          rotatedHalvedCount++;
        }
      }
    }

    counts["_total"] = total;
    counts["_circular"] = circularCount;
    counts["_non_circular"] = total - circularCount;

    // Component counts keyed as "component:<name>"
    counts["component:rotated_halved"] = rotatedHalvedCount;
    counts["component:rotated_quartered"] = rotatedQuarteredCount;
    for (const comp of [
      LOOPComponent.MIRRORED,
      LOOPComponent.FLIPPED,
      LOOPComponent.SWAPPED,
      LOOPComponent.INVERTED,
      LOOPComponent.REWOUND,
    ]) {
      counts[`component:${comp}`] = componentCounts.get(comp) ?? 0;
    }

    return counts;
  });

  // --- Derived: layout ---

  const maxColumns = $derived(getMaxColumnsForWidth(containerWidth));

  // --- Persistence effect ---

  $effect(() => {
    // Read all reactive values to track them
    const _source = source;
    const _sortMethod = sortMethod;
    const _sortDirection = sortDirection;
    const _filters = activeFilters;
    const _connectives = connectives;
    const _columns = columns;
    const viewMode = _viewMode;

    if (!config.persistKey) return;

    // Serialize only non-locked filters
    const userFilters: Array<[string, ActiveFilter]> = [];
    for (const [key, filter] of _filters) {
      if (!filter.locked) {
        userFilters.push([key, filter]);
      }
    }

    persist(config.persistKey, {
      source: _source,
      sortMethod: _sortMethod,
      sortDirection: _sortDirection,
      sortChosen,
      activeFilters: userFilters,
      connectives: _connectives,
      columns: _columns,
      viewMode,
    });
  });

  // --- Library mutation listeners ---

  const usesSharedLibraryPages = (): boolean =>
    !!config.progressiveLibrary &&
    source === "my-library" &&
    authState.isFullAccount &&
    _viewMode.granularity !== "solo";

  const cleanupMutated = $effect.root(() => {
    // The engine owns the pool, so it hands it to the mandala index whenever
    // a Mandala filter is active: a filter restored on reload resolves without
    // the picker ever opening. The index measures in idle slices and reads
    // saved answers first, and nothing is handed over without the filter.
    // Untracked so this effect never depends on the index's own pool.
    $effect(() => {
      if (!hasMandalaFilter || !sectionsReady) return;
      const pool = allSequences;
      untrack(() => mandalaIndex.setPool(pool));
    });

    $effect(() => {
      if (!hasMandalaFilter) mandalaSettledSource = null;
      else if (mandalaSettled && poolComplete) mandalaSettledSource = source;
    });

    $effect(() => {
      return onLibraryMutated((sequenceId) => {
        if (usesSharedLibraryPages()) return;
        libraryCache = libraryCache?.filter((s) => s.id !== sequenceId) ?? null;
        loaderService.removeFromCache(sequenceId);
        allSequences = allSequences.filter((s) => s.id !== sequenceId);
      });
    });

    $effect(() => {
      return onLibrarySequenceAdded((sequence) => {
        if (usesSharedLibraryPages()) return;
        if (source === "my-library") {
          const librarySequence = withLibraryBrowseDate(sequence);
          if (libraryCache) {
            libraryCache = [librarySequence, ...libraryCache];
          }
          allSequences = deduplicateById([librarySequence, ...allSequences]);
        } else {
          // Invalidate cache so next switch fetches fresh data
          libraryCache = null;
        }
      });
    });

    $effect(() => {
      const currentEffectiveUserId = authState.effectiveUserId;
      const currentFullAccount = authState.isFullAccount;
      if (
        currentEffectiveUserId === lastEffectiveUserId &&
        currentFullAccount === lastFullAccount
      )
        return;

      // A preview switch can happen while this engine stays mounted. Empty the
      // previous account immediately, cancel its in-flight request, and load the
      // new account through the same path a fresh Library visit uses.
      lastEffectiveUserId = currentEffectiveUserId;
      lastFullAccount = currentFullAccount;
      libraryCache = null;
      libraryCacheUserId = null;
      unsubscribeLibraryPages?.();
      unsubscribeLibraryPages = null;
      if (config.progressiveLibrary && !currentFullAccount) {
        getLibraryPageLoader().clear();
      }
      if (source === "my-library") {
        // Public community requests are independent of account identity. Only
        // invalidate a request here when replacing the account-owned pool.
        poolLoadRevision += 1;
        allSequences = [];
        sectionsReady = false;
        if (initialized) void loadLibrarySequences();
      }
    });

    // Return root cleanup
    return () => {};
  });

  // --- Internal: load sequences ---

  async function loadCommunitySequences(refresh = false): Promise<void> {
    const requestRevision = ++poolLoadRevision;
    const isCurrentRequest = (): boolean =>
      requestRevision === poolLoadRevision && source === "community";

    try {
      isLoading = true;
      sectionsReady = false;
      error = null;
      // Another view read the whole catalogue from Firestore moments ago:
      // use it as-is instead of re-reading ~1,600 documents. Optional-called
      // so stub loaders without the method keep the old path.
      const fresh = refresh
        ? null
        : (loaderService.getFreshCatalog?.(FRESH_CATALOG_MAX_AGE_MS) ?? null);
      if (fresh) {
        if (!isCurrentRequest()) return;
        allSequences = deduplicateById(fresh);
        sectionsReady = true;
        appendExtraCommunitySequences(requestRevision);
        return;
      }
      // Saved results or the first Firestore page can populate Browse while
      // the remainder of the public catalog is still arriving.
      const early = refresh
        ? null
        : ((await loaderService.loadCachedSequenceMetadata?.()) ??
          (await loaderService.loadInitialSequenceMetadata?.()) ??
          null);
      if (early?.length && isCurrentRequest()) {
        allSequences = deduplicateById(early);
        sectionsReady = true;
        appendExtraCommunitySequences(requestRevision);
      }
      const sequences = refresh
        ? await loaderService.refreshFromFirestore()
        : early?.length && !networkStatusState.isOnline
          ? early
          : early?.length
            ? await loaderService.refreshFromFirestore()
            : await loaderService.loadSequenceMetadata();
      if (!isCurrentRequest()) return;
      allSequences = deduplicateById(sequences);
      sectionsReady = true;
      appendExtraCommunitySequences(requestRevision);
    } catch (err) {
      if (!isCurrentRequest()) return;
      console.error("[BrowseEngine] Failed to load community sequences:", err);
      noteServiceFailure(err);
      error = err instanceof Error ? err.message : "Failed to load sequences";
    } finally {
      if (isCurrentRequest()) isLoading = false;
    }
  }

  /** Append host-provided extras (e.g. the canonical T&D alphabet) to the
   * community pool without blocking first paint. Guarded on source so a
   * mid-resolve switch to my-library never pollutes the library view; the
   * next community load re-runs this (the provider caches its result). */
  function appendExtraCommunitySequences(requestRevision: number): void {
    const provider = config.extraCommunitySequences;
    if (!provider) return;
    // The pool is not complete until the extras land (or fail): a filter
    // that only the extras can satisfy must not read as empty meanwhile.
    const thisRequest = ++extrasRequest;
    extrasPending = true;
    const settle = () => {
      if (thisRequest === extrasRequest) extrasPending = false;
    };
    provider()
      .then((extra) => {
        if (
          requestRevision !== poolLoadRevision ||
          source !== "community" ||
          extra.length === 0
        )
          return;
        allSequences = deduplicateById([...allSequences, ...extra]);
      })
      .catch((err) => {
        if (requestRevision !== poolLoadRevision || source !== "community")
          return;
        console.error("[BrowseEngine] extraCommunitySequences failed:", err);
      })
      .finally(settle);
  }

  async function loadLibrarySequences(refresh = false): Promise<void> {
    const requestRevision = ++poolLoadRevision;
    unsubscribeLibraryPages?.();
    unsubscribeLibraryPages = null;
    isLoadingMore = false;
    loadMoreError = null;
    const requestedUserId = authState.effectiveUserId;
    const requestedFullAccount = authState.isFullAccount;
    const requestedViewMode = { ..._viewMode };
    const isCurrentRequest = (): boolean =>
      requestRevision === poolLoadRevision &&
      requestedUserId === authState.effectiveUserId &&
      requestedFullAccount === authState.isFullAccount &&
      source === "my-library" &&
      sameViewMode(_viewMode, requestedViewMode);

    if (!requestedUserId) {
      libraryComplete = true;
      allSequences = [];
      libraryCache = null;
      libraryCacheUserId = null;
      error = null;
      sectionsReady = true;
      isLoading = false;
      return;
    }

    const soloLoader = config.loadSoloLibrarySequences;
    if (requestedViewMode.granularity === "solo" && soloLoader) {
      if (!authState.isFullAccount) {
        error = "Create an account to view saved solo choreography";
        allSequences = [];
        sectionsReady = true;
        isLoading = false;
        return;
      }
      try {
        isLoading = true;
        sectionsReady = false;
        error = null;
        const sequences = (await soloLoader(requestedViewMode)).map(
          withLibraryBrowseDate
        );
        if (!isCurrentRequest()) return;
        allSequences = deduplicateById([...sequences]);
        sectionsReady = true;
      } catch (err) {
        if (!isCurrentRequest()) return;
        console.error("[BrowseEngine] Failed to load solo library:", err);
        error =
          err instanceof Error ? err.message : "Failed to load solo library";
        allSequences = [];
        sectionsReady = false;
      } finally {
        if (isCurrentRequest()) isLoading = false;
      }
      return;
    }

    // Fast path: use cached data
    if (
      !config.progressiveLibrary &&
      libraryCache &&
      libraryCacheUserId === requestedUserId
    ) {
      allSequences = libraryCache;
      sectionsReady = true;
      isLoading = false;
      return;
    }

    // The device cache survives sign-out and includes other sessions' work.
    // Only ids recorded for this guest are their saves; an empty ledger must
    // never fall back to showing the whole device cache.
    if (!authState.isFullAccount) {
      try {
        isLoading = true;
        sectionsReady = false;
        error = null;
        const savedIds = new Set(getSavedSequenceIds(requestedUserId));
        const rows = savedIds.size
          ? await (
              await import("#lib/shared/persistence/services/dexie-persistence-service.js")
            ).getAllSequences()
          : [];
        const local = deduplicateById(
          rows
            .filter((sequence) => savedIds.has(sequence.id))
            .map(withLibraryBrowseDate)
        );
        if (!isCurrentRequest()) return;
        allSequences = local;
        libraryComplete = true;
        libraryCache = local;
        libraryCacheUserId = requestedUserId;
        sectionsReady = true;
      } catch (err) {
        if (!isCurrentRequest()) return;
        console.error("[BrowseEngine] Failed to load local library:", err);
        error = err instanceof Error ? err.message : "Failed to load library";
      } finally {
        if (isCurrentRequest()) isLoading = false;
      }
      return;
    }

    // Auth guard (full-account Firestore path)
    if (!authState.isAuthenticated) {
      error = "Please sign in to view your library";
      allSequences = [];
      sectionsReady = false;
      isLoading = false;
      return;
    }

    const libRepo = getLibraryRepository();
    if (!libRepo) {
      error = "Library service unavailable";
      allSequences = [];
      sectionsReady = false;
      isLoading = false;
      return;
    }

    if (config.progressiveLibrary) {
      // A newer load may have subscribed during the awaits above, so widen
      // the null this function narrowed it to at its start.
      (unsubscribeLibraryPages as (() => void) | null)?.();
      const pageLoader = getLibraryPageLoader();
      isLoading = true;
      isLoadingMore = false;
      loadMoreError = null;
      error = null;
      sectionsReady = false;
      unsubscribeLibraryPages = pageLoader.subscribe(
        requestedUserId,
        (snapshot) => {
          if (!isCurrentRequest()) return;
          allSequences = deduplicateById(
            snapshot.rows.map(withLibraryBrowseDate)
          );
          libraryComplete = snapshot.complete;
          sectionsReady = snapshot.rows.length > 0 || snapshot.complete;
          isLoading = !sectionsReady && snapshot.loading;
          isLoadingMore = sectionsReady && snapshot.loading;
          loadMoreError = sectionsReady ? snapshot.error : null;
          error = !sectionsReady ? snapshot.error : null;
        }
      );
      await pageLoader.load(requestedUserId, refresh);
      return;
    }

    try {
      isLoading = true;
      sectionsReady = false;
      error = null;
      const sequences = await libRepo.getSequences();
      if (!isCurrentRequest()) return;
      const deduped = deduplicateById(
        (sequences as SequenceData[]).map(withLibraryBrowseDate)
      );
      allSequences = deduped;
      libraryCache = deduped;
      libraryCacheUserId = requestedUserId;
      sectionsReady = true;
    } catch (err) {
      if (!isCurrentRequest()) return;
      console.error("[BrowseEngine] Failed to load library sequences:", err);
      error = err instanceof Error ? err.message : "Failed to load library";
    } finally {
      if (isCurrentRequest()) isLoading = false;
    }
  }

  // --- Layout helpers ---

  function triggerTransition(): void {
    isTransitioning = true;
    if (transitionTimeout) clearTimeout(transitionTimeout);
    transitionTimeout = setTimeout(() => {
      isTransitioning = false;
      transitionTimeout = null;
    }, 200);
  }

  function persistColumns(cols: number): void {
    // A write here always follows a deliberate setColumns. Store the choice
    // under the CURRENT width bucket only — other viewport classes keep
    // auto-adapting to their own defaults.
    const key = getWidthBucketKey(containerWidth);
    const buckets = settingsService.settings.gridZoomByBucket ?? {};
    if (buckets[key] !== cols) {
      settingsService.updateSetting("gridZoomByBucket", {
        ...buckets,
        [key]: cols,
      });
    }
  }

  // --- Public API ---

  const engine: BrowseEngine = {
    // Reactive getters
    get isLoading() {
      return isLoading;
    },
    get isResolvingFilters() {
      return mandalaResolving;
    },
    get poolComplete() {
      return poolComplete;
    },
    get isLoadingMore() {
      return isLoadingMore;
    },
    get loadMoreError() {
      return loadMoreError;
    },
    get isLibraryComplete() {
      return (
        source !== "my-library" ||
        !config.progressiveLibrary ||
        _viewMode.granularity === "solo" ||
        libraryComplete
      );
    },
    get error() {
      return error;
    },
    get source() {
      return source;
    },
    get allSequences() {
      return allSequences;
    },
    get sequences() {
      return filteredAndSorted;
    },
    get resultCount() {
      return filteredAndSorted.length;
    },
    get sections() {
      return sections;
    },
    get sectionsReady() {
      return sectionsReady;
    },
    get searchQuery() {
      return _searchQuery;
    },
    get sortMethod() {
      return sortMethod;
    },
    get sortDirection() {
      return sortDirection;
    },
    get activeFilters() {
      return activeFilters;
    },
    get allFilterChips() {
      return allFilterChips;
    },
    get userFilterCount() {
      return userFilterCount;
    },
    get hasActiveFilters() {
      return hasActiveFilters;
    },
    get connectives() {
      return connectives;
    },

    // Layout (flat getters). `columns` is the DESIRED density; the render count
    // is it clamped to the current width — desired is never mutated by width.
    get columnCount() {
      return clampColumnsToWidth(columns, containerWidth, minColumns);
    },
    get canZoomIn() {
      // Compare the VISIBLE count (desired may exceed the width's max).
      return (
        clampColumnsToWidth(columns, containerWidth, minColumns) < maxColumns
      );
    },
    get canZoomOut() {
      return (
        clampColumnsToWidth(columns, containerWidth, minColumns) > minColumns
      );
    },
    get isTransitioning() {
      return isTransitioning;
    },

    // Source / section state
    get canSwitchSource() {
      return (
        config.allowSourceToggle !== false && (config.sources?.length ?? 2) > 1
      );
    },
    get sectionsEnabled() {
      return _sectionsEnabled;
    },
    get sectionGroupBy() {
      return effectiveSectionGroupBy;
    },

    get viewMode() {
      return _viewMode;
    },

    get availableLengths() {
      return availableLengths;
    },
    get availableLevels() {
      return availableLevels;
    },
    get availableMaxTurnIntensities() {
      return availableMaxTurnIntensities;
    },
    get loopTypeCounts() {
      return loopTypeCounts;
    },

    // --- Initialize / Refresh ---
    async initialize(): Promise<void> {
      initialized = true;
      if (source === "my-library") await loadLibrarySequences();
      else await loadCommunitySequences();
    },

    setPool(sequences: readonly SequenceData[]): void {
      poolLoadRevision += 1;
      const pool =
        source === "my-library"
          ? sequences.map(withLibraryBrowseDate)
          : [...sequences];
      allSequences = deduplicateById(pool);
      // A host pool is complete as given; no extras are coming for it.
      extrasRequest += 1;
      extrasPending = false;
      // The host owns the list, so there is nothing left to wait for — without
      // this the panel sits on its skeleton forever.
      sectionsReady = true;
      isLoading = false;
      error = null;
    },

    async refresh(): Promise<void> {
      libraryCache = null;
      libraryCacheUserId = null;
      if (source === "my-library") await loadLibrarySequences(true);
      else await loadCommunitySequences(true);
    },

    // --- Search ---
    setSearch(query: string): void {
      _searchQuery = query;
    },

    // --- Source ---
    async setSource(newSource: SequenceSource): Promise<void> {
      // Auth guard for library
      if (newSource === "my-library" && !authState.isAuthenticated) {
        return;
      }
      // Skip if already showing this source with data loaded
      if (newSource === source && sectionsReady) {
        return;
      }
      source = newSource;
      if (newSource === "my-library") {
        await loadLibrarySequences();
      } else {
        await loadCommunitySequences();
      }
    },

    // --- Sort ---
    setSort(method: BrowseSortMethod, direction: "asc" | "desc"): void {
      sortMethod = method;
      sortDirection = direction;
      sortChosen = true;
      // Pipeline recomputes via $derived automatically
    },

    // --- Filters ---
    addFilter(
      type: BrowseFilterType,
      value: BrowseFilterValue,
      label: string,
      chipColor: string
    ): void {
      // Stacking filters get one key PER VALUE: loop components and TnD
      // families stack as requirements (mirrored AND swapped), single-valued
      // categories stack as alternatives (alpha OR beta — multi-filter owns
      // that grouping). Everything else stays one-per-type: re-adding
      // replaces.
      const stacks =
        type === BrowseFilterType.LOOP_TYPE ||
        type === BrowseFilterType.TND_FAMILY ||
        OR_STACKING_TYPES.has(type);
      const key = stacks ? `${type}:${String(value)}` : String(type);
      // Don't overwrite locked constraints. Locked constraints key by bare
      // type, so stacked adds must also respect a locked same-type entry.
      const existing = activeFilters.get(key);
      if (existing?.locked) return;
      if (stacks && activeFilters.get(String(type))?.locked) return;

      const newMap = new Map(activeFilters);
      newMap.set(key, {
        type,
        value,
        label,
        chipColor,
        locked: false,
      });
      activeFilters = newMap;
    },

    removeFilter(typeKey: string): void {
      // Exact key, plus any stacked children under it — so
      // removeFilter("cap_type") clears every "cap_type:<value>" loop
      // filter, while removeFilter("cap_type:component:mirrored") clears
      // just the one.
      const targets = [...activeFilters.keys()].filter(
        (k) =>
          (k === typeKey || k.startsWith(`${typeKey}:`)) &&
          !activeFilters.get(k)?.locked
      );
      if (targets.length === 0) return;

      const newMap = new Map(activeFilters);
      for (const k of targets) newMap.delete(k);
      activeFilters = newMap;
    },

    setConnective(type: BrowseFilterType, connective: FilterConnective): void {
      if (!CONNECTIVE_STACKING_TYPES.has(type)) return;
      const key = String(type);
      if (connectives[key] === connective) return;
      connectives = { ...connectives, [key]: connective };
    },

    clearUserFilters(): void {
      // Keep only locked filters
      const newMap = new Map<string, ActiveFilter>();
      for (const [key, filter] of activeFilters) {
        if (filter.locked) {
          newMap.set(key, filter);
        }
      }
      activeFilters = newMap;
    },

    replaceUserFilters(
      entries: ReadonlyArray<readonly [string, ActiveFilter]>,
      nextConnectives: Readonly<Record<string, FilterConnective>>
    ): void {
      const newMap = new Map<string, ActiveFilter>();
      for (const [key, filter] of activeFilters) {
        if (filter.locked) newMap.set(key, filter);
      }
      for (const [key, filter] of entries) {
        if (newMap.has(key)) continue;
        newMap.set(key, { ...filter, locked: false });
      }
      activeFilters = newMap;
      connectives = { ...nextConnectives };
    },

    getFilteredCount(
      candidateType: BrowseFilterType,
      candidateValue: BrowseFilterValue
    ): number {
      // Compose the ACTUAL result pipeline (filters AND search) — counts
      // are previews of results, and ignoring an active search let a
      // count>0 pick land on a zero-result grid.
      return getMultiFilteredCount(
        searchedPool,
        candidateType,
        candidateValue,
        activeFilters,
        connectives
      );
    },

    getFacetPool(candidateType: BrowseFilterType): SequenceData[] {
      return getMultiFacetPool(searchedPool, candidateType, activeFilters, connectives);
    },

    // --- Favorites ---
    async toggleFavorite(sequenceId: string): Promise<void> {
      if (isPreviewReadOnly()) return;
      try {
        const newStatus = await doToggleFavorite(sequenceId);
        const update = (seq: SequenceData) =>
          seq.id === sequenceId ? { ...seq, isFavorite: newStatus } : seq;

        allSequences = allSequences.map(update);

        // Update library cache too
        if (libraryCache) {
          libraryCache = libraryCache.map(update);
        }
      } catch (err) {
        // No optimistic flip happens before this point — the local
        // state only updates after doToggleFavorite resolves — so there
        // is nothing to revert here, just surface the failure.
        console.error("[BrowseEngine] Failed to toggle favorite:", err);
        toast.error("Couldn't update favorite. Please try again.");
      }
    },

    // --- Layout ---
    setColumns(newColumns: number): void {
      const max = getMaxColumnsForWidth(containerWidth);
      const clamped = Math.max(minColumns, Math.min(max, newColumns));
      if (clamped !== columns) {
        columns = clamped;
        triggerTransition();
        persistColumns(clamped);
      }
    },

    updateContainerWidth(width: number): void {
      if (width <= 0 || width === containerWidth) return;
      containerWidth = width;

      if (columnsPinned) return;

      // Resolve density for THIS width's bucket: the user's stored choice for
      // this viewport class if they made one, else the bucket default (dense
      // on 4K, readable on phones). Never persisted here — only a deliberate
      // setColumns writes, so transient clamps can't masquerade as choices.
      const key = getWidthBucketKey(width);
      const chosen = settingsService.settings.gridZoomByBucket?.[key];
      const target = Math.max(
        minColumns,
        chosen ?? getDefaultColumnsForWidth(width)
      );
      if (target !== columns) {
        columns = target;
      }
    },

    zoomIn(): void {
      // Step from what's VISIBLE (columns clamped to this width), so the first
      // press always changes the grid even if desired > width max.
      engine.setColumns(engine.columnCount + 1);
    },

    zoomOut(): void {
      engine.setColumns(engine.columnCount - 1);
    },

    // --- Sections ---
    setSectionsEnabled(enabled: boolean): void {
      _sectionsEnabled = enabled;
    },

    setSectionGroupBy(groupBy: SectionGroupBy): void {
      // Pin grouping as an explicit override; pass "none" semantics via null is
      // not exposed here, so callers clear by re-selecting the sort-driven group.
      _sectionGroupByOverride = groupBy;
    },

    setViewMode(mode: BrowseViewMode): void {
      // Grouping follows sort + view subject via effectiveSectionGroupBy, so no
      // manual groupBy bookkeeping is needed here anymore.
      const needsReload =
        source === "my-library" &&
        !!config.loadSoloLibrarySequences &&
        (_viewMode.granularity !== mode.granularity ||
          _viewMode.subject !== mode.subject ||
          (_viewMode.granularity === "solo" && _viewMode.hand !== mode.hand));
      _viewMode = mode;
      if (needsReload) {
        void loadLibrarySequences();
      }
    },

    // --- Cache ---
    invalidateLibraryCache(): void {
      libraryCache = null;
      libraryCacheUserId = null;
    },

    // --- Cleanup ---
    destroy(): void {
      poolLoadRevision += 1;
      unsubscribeLibraryPages?.();
      cleanupMutated();
      if (transitionTimeout) {
        clearTimeout(transitionTimeout);
        transitionTimeout = null;
      }
    },
  };

  return engine;
}
