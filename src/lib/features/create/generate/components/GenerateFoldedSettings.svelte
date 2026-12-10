<!--
GenerateFoldedSettings - The settings cards folded to one row on a phone.

Once a sequence is on screen, a narrow phone gives it the room the cards held
(GeneratePanel decides when). The row names the recipe that made it and keeps
Regenerate in reach; tapping the summary opens the cards again.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import FontAwesomeIcon from "#lib/shared/foundation/ui/FontAwesomeIcon.svelte";
  import type { Snippet } from "svelte";

  let {
    summary,
    onOpen,
    height = $bindable(0),
    regenerate,
  }: {
    /** The recipe in one line, from summarizeSetup. */
    summary: string;
    onOpen: () => void;
    /** This row's own height, for the layout's tool panel ask. */
    height?: number;
    /** The Regenerate button (GenerateButtonCard). */
    regenerate: Snippet;
  } = $props();
</script>

<div class="folded-settings" bind:offsetHeight={height}>
  <button
    type="button"
    class="summary-button"
    aria-label="{t('viewer_header_show_settings')}, {summary}"
    onclick={onOpen}
  >
    <FontAwesomeIcon icon="sliders" style="solid" />
    <span class="summary-text">{summary}</span>
    <FontAwesomeIcon icon="chevron-up" style="solid" />
  </button>
  <div class="regenerate-slot">
    {@render regenerate()}
  </div>
</div>

<style>
  .folded-settings {
    display: grid;
    /* The summary takes what Regenerate leaves; Regenerate keeps its words
       whole. */
    grid-template-columns: minmax(0, 1fr) auto;
    gap: 8px;
    width: 100%;
    padding: 8px var(--settings-panel-inline-inset, 0.25rem);
  }

  .summary-button {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    min-height: 56px;
    padding: 0 14px;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.16));
    border-radius: 20px;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.06));
    color: var(--theme-text, white);
    font-size: var(--font-size-sm, 14px);
    font-weight: 600;
    cursor: pointer;
    transition:
      background-color var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .summary-button:hover {
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.1));
  }

  .summary-button:focus-visible {
    outline: 2px solid var(--theme-text, white);
    outline-offset: 2px;
  }

  .summary-button > :global(:first-child),
  .summary-button > :global(:last-child) {
    flex: none;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.7));
  }

  /* Beside Regenerate a phone leaves the summary about 115px, so it wraps
     rather than cutting the step count and LOOP off. German on a 360 phone
     ("8 Schritte" beside the longer "Neu generieren") needs a third line;
     three 14px lines at 1.25 still fit inside the row's 56px. */
  .summary-text {
    flex: 1;
    min-width: 0;
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 3;
    line-clamp: 3;
    overflow: hidden;
    line-height: 1.25;
    text-align: start;
    overflow-wrap: anywhere;
  }

  .regenerate-slot {
    display: flex;
    min-height: 56px;
    /* GenerateButtonCard fills its box; give it room for its icon and
       "Regenerate" in the longer languages. */
    min-width: 9.5rem;
    --card-text-size: var(--font-size-base, 16px);
    --card-text-weight: 700;
  }

  .regenerate-slot > :global(*) {
    flex: 1;
  }

  @media (prefers-reduced-motion: reduce) {
    .summary-button {
      transition: none;
    }
  }
</style>
