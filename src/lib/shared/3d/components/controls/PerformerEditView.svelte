<script lang="ts">
  /**
   * Editing a performer where the panel would otherwise cover the stage (a
   * phone, an unfolded Fold). The stage keeps its own share of the screen:
   * upright the choices sit in one band under it, sideways in a column beside
   * it, and the seven tools run along the bottom either way. The cast row
   * sits over the stage's top-left corner; Done is the one way out on screen.
   *
   * The workspace owns whether it is open, its arrangement and sizes
   * (`performerEditMetrics`) and the camera; this draws it. The choices are
   * the one PerformerHubDetail in its `band` layout, shared with the docked
   * column, and the cast row is the one PerformerSpine made compact.
   */
  import { untrack, type Snippet } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { flyFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { getViewer3DContext } from "../../context/viewer-3d-context";
  import { getPerformerColor } from "../../constants/performer-colors";
  import type { PerformerEditMetrics } from "../../domain/scene-control-layout";
  import type { ViewerControlSink } from "#lib/shared/sequence-viewer/domain/viewer-control-analytics.js";
  import { reportViewerControlChange } from "#lib/shared/sequence-viewer/domain/viewer-control-analytics.js";
  import PerformerHubDetail from "./PerformerHubDetail.svelte";
  import PerformerSpine from "./PerformerSpine.svelte";
  import {
    PERFORMER_TOOLS,
    type PerformerEditSink,
    type PerformerHubTab,
  } from "./performer-hub-types";

  interface Props {
    metrics: PerformerEditMetrics;
    activeTab?: PerformerHubTab;
    onDone: () => void;
    onSettingChange?: ViewerControlSink;
    onPerformerEdit?: PerformerEditSink;
    /** The cast row, so the workspace can keep the camera's subject below it. */
    castRow?: HTMLElement | null;
  }

  let {
    metrics,
    activeTab = $bindable("prop"),
    onDone,
    onSettingChange,
    onPerformerEdit,
    castRow = $bindable(null),
  }: Props = $props();

  const viewer = getViewer3DContext();
  const beside = $derived(metrics.arrangement === "beside");
  const performers = $derived(viewer.performerManager.performers);
  const selected = $derived(viewer.selectedPerformerIndices);
  const canRemove = $derived(
    selected.length > 0 && selected.length < performers.length
  );
  const performerColor = $derived(
    viewer.primaryPerformerIndex !== null
      ? getPerformerColor(viewer.primaryPerformerIndex)
      : "var(--theme-accent)"
  );

  let hub = $state<ReturnType<typeof PerformerHubDetail> | null>(null);
  let hubIdentity = $state<Snippet | null>(null);
  let rootEl = $state<HTMLElement | null>(null);

  // Upright the band has no head row, so the name control (rename on the
  // Character tool, or the empty selection's note and Select all) sits over
  // the stage's bottom-left corner, above the play bar.
  const showStageName = $derived(
    !beside &&
      hubIdentity !== null &&
      (activeTab === "character" || selected.length === 0)
  );
  let transportHeight = $state(0);
  $effect(() => {
    if (!showStageName || !rootEl) return;
    // The view sits beside the viewer, not inside it: the nearest box that
    // holds both has the play bar.
    let transport: HTMLElement | null = null;
    for (let box = rootEl.parentElement; box && !transport; box = box.parentElement) {
      transport = box.querySelector<HTMLElement>(".viewer-3d-canvas .timeline-anchor");
    }
    if (!transport) {
      transportHeight = 0;
      return;
    }
    const observer = new ResizeObserver(() => {
      transportHeight = transport.offsetHeight;
    });
    observer.observe(transport);
    transportHeight = transport.offsetHeight;
    return () => observer.disconnect();
  });
  const tabIndex = $derived(
    PERFORMER_TOOLS.findIndex((tool) => tool.id === activeTab)
  );

  function selectTab(tab: PerformerHubTab): void {
    const previous = activeTab;
    if (previous === tab) return;
    activeTab = tab;
    reportViewerControlChange(
      onSettingChange,
      "viewer_3d_performer",
      "tab",
      previous,
      tab
    );
  }

  function handleTabKeydown(event: KeyboardEvent): void {
    const step =
      event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const count = PERFORMER_TOOLS.length;
    const next = PERFORMER_TOOLS[(tabIndex + step + count) % count];
    if (!next) return;
    selectTab(next.id);
    (event.currentTarget as HTMLElement)
      .querySelector<HTMLElement>(`#hub-tab-${next.id}`)
      ?.focus();
  }

  // The choices slide in from the side they sit on. Kept in a plain value
  // because the way out reads it after this view's deriveds have gone inert.
  const enterFrom = (isBeside: boolean) =>
    isBeside
      ? { x: 24, y: 0, duration: DURATION.emphasis }
      : { x: 0, y: 24, duration: DURATION.emphasis };
  let enter = enterFrom(untrack(() => beside));
  $effect.pre(() => {
    enter = enterFrom(beside);
  });
</script>

{#snippet doneButton()}
  <button class="done-button" type="button" onclick={onDone}>
    {t("viewer_ui_done")}
  </button>
{/snippet}

<div
  bind:this={rootEl}
  class="performer-edit-view"
  class:beside
  data-performer-edit-view
  data-arrangement={metrics.arrangement}
  style:--edit-band="{metrics.bandHeight}px"
  style:--edit-column="{metrics.columnWidth}px"
  style:--edit-tools="{metrics.toolsRowHeight}px"
  style:--performer-color={performerColor}
>
  <div
    class="cast-row"
    bind:this={castRow}
    transition:flyFade={{ y: -12, duration: DURATION.emphasis }}
  >
    <PerformerSpine compact {onSettingChange} />
  </div>

  {#if !beside}
    <div
      class="stage-actions"
      transition:flyFade={{ y: -12, duration: DURATION.emphasis }}
    >
      {#if selected.length > 0}
        <button
          class="icon-action"
          type="button"
          aria-label="Tap floor to place"
          title="Tap floor to place"
          onclick={() => viewer.startPerformerPlacement()}
        >
          <i class="fas fa-location-dot" aria-hidden="true"></i>
        </button>
      {/if}
      {#if canRemove}
        <button
          class="icon-action remove"
          type="button"
          aria-label="Remove performer"
          title="Remove performer"
          onclick={() => hub?.requestRemovePerformer()}
        >
          <i class="fas fa-trash-can" aria-hidden="true"></i>
        </button>
      {/if}
      {@render doneButton()}
    </div>
  {/if}

  {#if showStageName && hubIdentity}
    <div
      class="stage-name"
      data-performer-edit-name
      style:--edit-transport="{transportHeight}px"
      transition:flyFade={{ y: 12, duration: DURATION.normal }}
    >
      {@render hubIdentity()}
    </div>
  {/if}

  <div class="choices" data-performer-edit-choices transition:flyFade={enter}>
    <PerformerHubDetail
      bind:this={hub}
      bind:activeTab
      bind:identity={hubIdentity}
      layout="band"
      bandHead={beside ? doneButton : undefined}
      pagerControls={beside ? "footer" : "sides"}
      {onSettingChange}
      {onPerformerEdit}
    />
  </div>

  <div
    class="tools-row"
    role="tablist"
    tabindex="-1"
    aria-label="Performer tools"
    onkeydown={handleTabKeydown}
    transition:flyFade={{ y: 24, duration: DURATION.emphasis }}
  >
    {#each PERFORMER_TOOLS as tool (tool.id)}
      <button
        id="hub-tab-{tool.id}"
        class="tool"
        class:active={activeTab === tool.id}
        type="button"
        role="tab"
        aria-selected={activeTab === tool.id}
        aria-controls="hub-panel-{tool.id}"
        tabindex={activeTab === tool.id ? 0 : -1}
        data-performer-tool={tool.id}
        onclick={() => selectTab(tool.id)}
      >
        <i class="fas {tool.icon}" aria-hidden="true"></i>
        <span class="tool-label">{tool.label}</span>
      </button>
    {/each}
  </div>
</div>

<style>
  /* The theme's panel colour is see-through; laid over a solid floor, the
     band, column, tools row and cast row stay opaque in every theme. */
  [data-performer-edit-view] {
    --edit-surface: linear-gradient(
        var(--theme-panel-bg, #0c0e16),
        var(--theme-panel-bg, #0c0e16)
      ),
      #0c0e16;
  }

  .performer-edit-view {
    position: absolute;
    inset: 0;
    z-index: 41;
    pointer-events: none;
  }

  .performer-edit-view > * {
    pointer-events: auto;
  }

  /* ─── Over the stage ─── */
  .cast-row {
    position: absolute;
    top: var(--scene-performer-bar-top, 12px);
    left: var(--scene-controls-left, 12px);
    max-width: calc(
      100% - var(--scene-controls-left, 12px) - var(--edit-column, 0px) - 15rem
    );
    padding: 4px;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.14));
    border-radius: 14px;
    background: var(--edit-surface);
    box-shadow: var(--theme-panel-shadow, 0 1rem 3rem rgba(0, 0, 0, 0.5));
  }

  .beside .cast-row {
    max-width: calc(
      100% - var(--scene-controls-left, 12px) - var(--edit-column) - 12px
    );
  }

  .stage-actions {
    position: absolute;
    top: var(--scene-controls-top, 12px);
    right: 12px;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .icon-action {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    padding: 0;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.14));
    border-radius: 12px;
    background: var(--edit-surface);
    color: var(--theme-text, #fff);
    font-size: var(--font-size-base);
    cursor: pointer;
    box-shadow: var(--theme-panel-shadow, 0 1rem 3rem rgba(0, 0, 0, 0.5));
    transition: background-color var(--transition-fast);
  }

  .icon-action:hover {
    background: var(--theme-card-hover-bg, #1b1e2a);
  }

  .icon-action.remove {
    color: var(--semantic-error, #ff6b6b);
  }

  .done-button {
    min-width: 72px;
    min-height: 44px;
    padding: 0 16px;
    border: none;
    border-radius: 12px;
    background: var(--theme-accent, #4a9eff);
    color: var(--text-on-accent, #fff);
    font-size: var(--font-size-min, 14px);
    font-weight: 800;
    cursor: pointer;
    white-space: nowrap;
    box-shadow: var(--theme-panel-shadow, 0 1rem 3rem rgba(0, 0, 0, 0.5));
    transition: filter var(--transition-fast);
  }

  .done-button:hover {
    filter: brightness(1.1);
  }

  /* Upright: the name control over the stage's bottom-left corner. */
  .stage-name {
    position: absolute;
    bottom: calc(
      var(--edit-tools) + var(--edit-band) + var(--edit-transport, 0px) + 8px
    );
    left: var(--scene-controls-left, 12px);
    display: flex;
    align-items: center;
    max-width: calc(100% - 2 * var(--scene-controls-left, 12px));
    min-height: 44px;
    /* The compact name header pulls itself 4px past its box top and bottom. */
    padding: 4px 6px 8px 12px;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.14));
    border-radius: 14px;
    background: var(--edit-surface);
    box-shadow: var(--theme-panel-shadow, 0 1rem 3rem rgba(0, 0, 0, 0.5));
  }

  .stage-name :global(.performer-name-btn) {
    min-height: 44px;
  }

  /* ─── The band (upright) or the column (sideways) ─── */
  .choices {
    position: absolute;
    right: 0;
    bottom: var(--edit-tools);
    left: 0;
    height: var(--edit-band);
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--edit-surface);
  }

  .beside .choices {
    top: 0;
    left: auto;
    width: var(--edit-column);
    height: auto;
    border-top: none;
    border-left: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
  }

  /* ─── Tools row: the only tab row on screen ─── */
  .tools-row {
    position: absolute;
    right: 0;
    bottom: 0;
    left: 0;
    height: var(--edit-tools);
    display: grid;
    grid-template-columns: repeat(7, minmax(0, 1fr));
    gap: 2px;
    padding: 4px max(6px, env(safe-area-inset-right))
      max(4px, env(safe-area-inset-bottom)) max(6px, env(safe-area-inset-left));
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--edit-surface);
  }

  .tool {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 3px;
    min-width: 0;
    min-height: 44px;
    padding: 2px;
    border: none;
    border-radius: 10px;
    background: transparent;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.7));
    cursor: pointer;
    transition:
      color var(--transition-fast),
      background-color var(--transition-fast);
    -webkit-tap-highlight-color: transparent;
  }

  .tool i {
    font-size: var(--font-size-base);
  }

  .tool-label {
    max-width: 100%;
    overflow: hidden;
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .tool:hover {
    color: var(--theme-text, #fff);
  }

  .tool.active {
    background: color-mix(in srgb, var(--performer-color) 18%, transparent);
    color: var(--performer-color);
  }

  button:focus-visible {
    outline: 2px solid var(--performer-color, var(--theme-accent));
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .icon-action,
    .done-button,
    .tool {
      transition: none;
    }
  }
</style>
