<!--
LevelFilterChip.svelte - Dropdown chip for difficulty level filtering.
Options: All, then each level the host offers. Each shows contextual count.
-->
<script lang="ts">
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import FilterChipBase from "./FilterChipBase.svelte";
  import ChipPopoverOption from "./ChipPopoverOption.svelte";
  import { BrowseFilterType } from "#lib/shared/persistence/domain/enums/filtering-enums.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { BrowseFilterValue } from "#lib/shared/persistence/domain/types/filtering-types.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import { onMount } from "svelte";

  interface Props {
    activeLevel: number | null;
    /** The engine's `availableLevels`. */
    availableLevels: readonly number[];
    onSelect: (level: number | null) => void;
    getFilteredCount?: (
      candidateType: BrowseFilterType,
      candidateValue: BrowseFilterValue
    ) => number;
  }

  let { activeLevel, availableLevels, onSelect, getFilteredCount }: Props =
    $props();

  let isOpen = $state(false);
  let hapticService: HapticFeedback | null = null;

  onMount(() => {
    hapticService = getHapticFeedback() ?? null;
  });

  const label = $derived(
    activeLevel
      ? t("browse_filter_level", { level: String(activeLevel) })
      : t("browse_chip_level")
  );
  const isActive = $derived(activeLevel !== null);

  // Compute counts lazily when dropdown is open
  const levelCounts = $derived.by(() => {
    if (!isOpen || !getFilteredCount) return null;
    return new Map(
      availableLevels.map((level) => [
        level,
        getFilteredCount(BrowseFilterType.DIFFICULTY, level),
      ])
    );
  });

  const levels = $derived<{ value: number | null; label: string }[]>([
    { value: null, label: t("browse_all_levels") },
    ...availableLevels.map((level) => ({
      value: level,
      label: t("browse_level_n", { n: String(level) }),
    })),
  ]);

  function handleToggle() {
    isOpen = !isOpen;
  }

  function handleSelect(level: number | null) {
    hapticService?.trigger("selection");
    onSelect(level);
    isOpen = false;
  }

  function handlePointerDownOutside(event: PointerEvent) {
    const target = event.target as HTMLElement;
    if (!target.closest(".level-chip-wrapper")) {
      isOpen = false;
    }
  }

  $effect(() => {
    if (!isOpen) return;
    document.addEventListener("pointerdown", handlePointerDownOutside, true);
    return () =>
      document.removeEventListener(
        "pointerdown",
        handlePointerDownOutside,
        true
      );
  });
</script>

<div class="level-chip-wrapper">
  <FilterChipBase
    {label}
    icon="fas fa-layer-group"
    active={isActive}
    chipColor="var(--semantic-info)"
    mode="dropdown"
    expanded={isOpen}
    ondismiss={() => (isOpen = false)}
    onclick={handleToggle}
    ghostKind="browse-filter"
  >
    {#snippet children()}
      {#each levels as level}
        <ChipPopoverOption
          label={level.label}
          selected={activeLevel === level.value}
          count={level.value !== null
            ? (levelCounts?.get(level.value) ?? null)
            : null}
          ghostKind="filter-option"
          onclick={() => handleSelect(level.value)}
        />
      {/each}
    {/snippet}
  </FilterChipBase>
</div>

<style>
  /* The chip's accent, inherited by every option row in its popover — the
     popover is a DOM child of this wrapper even though it paints on top of the
     page. */
  .level-chip-wrapper {
    --chip-option-color: var(--semantic-info);
    position: relative;
  }
</style>
