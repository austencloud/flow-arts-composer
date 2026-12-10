<script lang="ts">
  import { Popover } from "bits-ui";
  import { tick, type Snippet } from "svelte";
  import BpmChips from "#lib/shared/animation-engine/components/controls/BpmChips.svelte";
  import WordHeader from "#lib/shared/animation-engine/components/layers/WordHeader.svelte";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getFuseContext } from "../context/fuse-context";
  import { fusePathSpokenName } from "../domain/fuse-path-spoken-name";
  import { fuseRecipePanel } from "../state/fuse-recipe-panel.svelte";
  import type { FuseSide } from "../state/fuse-shuffle-pool.svelte";
  import FuseAnimationPreview from "./FuseAnimationPreview.svelte";
  import FuseCustomizeDock from "./FuseCustomizeDock.svelte";
  import FuseMobileControls from "./FuseMobileControls.svelte";
  import FuseSourceCard from "./FuseSourceCard.svelte";
  import { fuseStageChrome } from "../state/fuse-stage-chrome.svelte";
  import { FUSE_STAGE_NARROW } from "../services/fuse-side-by-side";

  let {
    onOpenViewer,
    onShare,
    onSave,
    onBuildPath,
    onEditPath,
    onOpenSettings,
    onEditPairing,
    onToggleCustomize,
    customizeOpen = false,
    customizeDocked = false,
    compact = false,
    sideControls = false,
    sideHeader,
  }: {
    onOpenViewer: () => Promise<void>;
    onShare: () => Promise<void>;
    onSave: () => Promise<void>;
    onBuildPath: (side: FuseSide) => void;
    onEditPath: (side: FuseSide) => void;
    onOpenSettings: (side: FuseSide) => void;
    /** Opens the Pairing editor from the derived follower's badge. */
    onEditPairing?: () => void;
    /** Opens Customize beside the result, or puts it away. */
    onToggleCustomize?: () => void | Promise<void>;
    customizeOpen?: boolean;
    /** Customize is open with no room for the side column: it docks
     *  under the result in place of its button row. */
    customizeDocked?: boolean;
    compact?: boolean;
    /** Short landscape: the compact controls sit beside the result instead of
     * below it, so the result is not squeezed into a strip. */
    sideControls?: boolean;
    /** Short landscape: the page's Separate | Linked switch, shown at the top
     * of the controls' column so its row's height goes to the result. */
    sideHeader?: Snippet;
  } = $props();
  const besideHeader = $derived(compact && sideControls && !!sideHeader);
  const { state: fuseState } = getFuseContext();
  let tempoOpen = $state(false);

  // The two hands' own previews sit as small insets in the stage's top corners
  // at every size, playing with the combined result; there is no other view.
  // The Customize dock takes the room the insets would use, so while it is up
  // the result is drawn whole at the full height that is left.
  const previewDecomposed = $derived(!customizeDocked);

  // On a wide stage the dock goes beside the result or under it at its own
  // drawer height, whichever leaves the bigger square result. Beside suits a
  // stage stacked under the paths (wide and short); in a stage standing beside
  // the paths it left the result 111px wide at 1333x1107. The stage's box is
  // set by the workspace grid, not by the dock, so the choice cannot flip-flop.
  // Beside, the dock takes only the width the square result cannot use, from
  // 300 (its narrowest before) up to 440.
  const DOCK_BESIDE_MIN_PX = 300;
  const DOCK_BESIDE_MAX_PX = 440;
  const DOCK_UNDER_PX = 360; // FuseCustomizeDock's tallest drawer height
  const STAGE_GAP_PX = 14;
  const STAGE_PAD_PX = 40; // the stage's padding on both sides, near enough
  let stageWidth = $state(0);
  let stageHeight = $state(0);
  /** The Customize dock's narrowest width with its tabs and Done whole. */
  let dockHeadNeed = $state(0);
  let headingHeight = $state(0);
  let wrapWidth = $state(0);
  let wrapHeight = $state(0);
  let controlsHeight = $state(0);
  let controlsEl = $state<HTMLElement | null>(null);
  let captionEl = $state<HTMLElement | null>(null);
  // The control row is one line while the four buttons fit side by side at
  // their own widths in this language, and two lines (Open viewer on top)
  // under that. The widths are measured, not a breakpoint: Russian's Save
  // result is wider than English's. 620 until they are measured.
  let singleNeed = $state(FUSE_STAGE_NARROW);
  let twoNeed = $state(0);
  const controlsTwoRows = $derived(wrapWidth > 0 && wrapWidth < singleNeed);
  const CONTROL_GAP = 10;
  const TEMPO_MIN = 110;
  function naturalWidth(slot: Element | null | undefined): number {
    const button = slot?.querySelector<HTMLElement>("button");
    if (!button) return 0;
    const before = button.style.width;
    button.style.width = "max-content";
    const width = button.getBoundingClientRect().width;
    button.style.width = before;
    return Math.ceil(width);
  }
  function measureControls(): void {
    const row = controlsEl;
    if (!row || customizeDocked || fuseState.isFusing) return;
    const tempo = Math.max(
      TEMPO_MIN,
      naturalWidth(row.querySelector(".bpm-compact"))
    );
    const viewer = naturalWidth(row.querySelector(".viewer-slot"));
    const save = naturalWidth(row.querySelector(".save-slot"));
    const share = naturalWidth(row.querySelector(".share-slot"));
    if (!viewer || !save || !share) return;
    singleNeed = tempo + viewer + save + share + 3 * CONTROL_GAP;
    twoNeed = Math.max(tempo + save + share + 2 * CONTROL_GAP, viewer);
  }
  // The words change with the language, so the widths are read again then.
  $effect(() => {
    void [
      t("fuse_preview_open_viewer"),
      t("fuse_preview_save_result"),
      t("fuse_action_share"),
      t("fuse_preview_bpm_unit"),
      compact,
      customizeDocked,
    ];
    if (compact) return;
    void tick().then(() => requestAnimationFrame(measureControls));
  });
  // The caption's length and tempo drop out when the panel's name leaves them
  // no room, rather than wrapping under it and being cut.
  let metaFits = $state(true);
  function fitMeta(): void {
    const caption = captionEl;
    const title = caption?.querySelector("h3");
    const meta = caption?.querySelector<HTMLElement>(".preview-meta");
    if (!caption || !title || !meta) return;
    const before = meta.style.position;
    meta.style.position = "static";
    const need =
      title.getBoundingClientRect().width +
      meta.getBoundingClientRect().width +
      (Number.parseFloat(getComputedStyle(caption).columnGap) || 0);
    meta.style.position = before;
    metaFits = need <= caption.clientWidth + 0.5;
  }
  $effect(() => {
    const caption = captionEl;
    if (!caption || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(fitMeta);
    observer.observe(caption);
    return () => observer.disconnect();
  });
  $effect(() => {
    void [
      fuseState.bpm,
      fuseState.appliedLength,
      t("fuse_preview_meta", { steps: 8, bpm: fuseState.bpm }),
    ];
    queueMicrotask(fitMeta);
  });
  // What the stage spends on everything but the result, for FuseLayout's call
  // on whether the paths sit beside it. Not published while the Customize dock
  // has the control row hidden, or on a phone's different stage.
  $effect(() => {
    if (compact || customizeDocked) return;
    if (!stageWidth || !wrapWidth || !wrapHeight || !controlsHeight) return;
    fuseStageChrome.x = stageWidth - wrapWidth;
    fuseStageChrome.base = stageHeight - wrapHeight - controlsHeight;
    fuseStageChrome.controls = controlsHeight;
    fuseStageChrome.wrapWidth = wrapWidth;
    fuseStageChrome.singleNeed = singleNeed;
    fuseStageChrome.twoNeed = twoNeed;
  });
  const dockFit = $derived.by(() => {
    const width = stageWidth - STAGE_PAD_PX;
    const height = stageHeight - STAGE_PAD_PX - headingHeight - STAGE_GAP_PX;
    const besideWidth = Math.round(
      Math.max(
        dockHeadNeed,
        Math.min(
          DOCK_BESIDE_MAX_PX,
          Math.max(DOCK_BESIDE_MIN_PX, width - height - STAGE_GAP_PX)
        )
      )
    );
    const beside = Math.min(width - besideWidth - STAGE_GAP_PX, height);
    const under = Math.min(width, height - DOCK_UNDER_PX - STAGE_GAP_PX);
    return {
      under: !compact && stageWidth > 0 && under > beside,
      besideWidth,
    };
  });

  let stageEl = $state<HTMLElement | null>(null);
  // Done replaces the dock with the button row, so focus goes back to the
  // Customize button that opened it.
  function closeCustomizeDock(): void {
    void Promise.resolve(onToggleCustomize?.())
      .then(() => tick())
      .then(() =>
        stageEl
          ?.querySelector<HTMLButtonElement>(
            `button[aria-label="${CSS.escape(t("shape_engine_customize_aria"))}"]`
          )
          ?.focus({ preventScroll: true })
      );
  }

  const leftName = $derived(
    fusePathSpokenName(fuseState.left.sequence) || t("fuse_side_left_path")
  );
  const rightName = $derived(
    fusePathSpokenName(fuseState.right.sequence) || t("fuse_side_right_path")
  );

  // The phone's follower badge sits where the leader keeps its menu button and
  // looks pressable, so it opens the rule that built the path, as the rule row
  // under the switch does.
  function openRule(): void {
    fuseRecipePanel.content = "recipe";
    fuseRecipePanel.destination = "pairing";
    fuseRecipePanel.open = true;
  }
  const editPairing = $derived(onEditPairing ?? openRule);
  const previewDescription = $derived(
    fuseState.previewSequence && fuseState.appliedLength
      ? t("fuse_preview_description", {
          left: leftName,
          right: rightName,
          steps: fuseState.appliedLength,
          bpm: fuseState.bpm,
        })
      : t("fuse_preview_loading_aria")
  );
  // Linked: the driver's new path draws in first and the follower's a beat
  // after. Shuffle has no leader; both hands redraw together.
  const redrawLeader = $derived(
    fuseState.mode === "symmetry" ? fuseState.driverSide : null
  );
</script>

<!-- The result's word, drawn as the Sequence Viewer's header draws it. The box
     keeps its height while there is no word to show. -->
{#snippet stageWord(align: "center" | "start")}
  <div class="stage-word">
    <WordHeader
      word={fuseState.previewWord}
      presentation="chrome"
      darkMode={true}
      {align}
    />
  </div>
{/snippet}

<section
  class="preview-stage"
  class:compact
  class:side-controls={compact && sideControls}
  class:side-header={besideHeader}
  class:customize-docked={customizeDocked}
  class:dock-under={customizeDocked && dockFit.under}
  style:--dock-beside-width={stageWidth > 0 ? `${dockFit.besideWidth}px` : null}
  style:--dock-head-need={dockHeadNeed > 0 ? `${dockHeadNeed}px` : null}
  class:decomposed={previewDecomposed}
  data-fuse-layout-region="preview"
  aria-labelledby="fuse-preview-heading"
  bind:this={stageEl}
  bind:clientWidth={stageWidth}
  bind:clientHeight={stageHeight}
>
  <header class="preview-heading" bind:clientHeight={headingHeight}>
    <div class="preview-title">
      {#if !compact}
        {@render stageWord("start")}
      {/if}
      <div class="preview-caption" bind:this={captionEl}>
        <h3 id="fuse-preview-heading">{t("fuse_preview_title")}</h3>
        <span class="preview-meta" class:dropped={!metaFits}>
          {t("fuse_preview_meta", {
            steps: fuseState.appliedLength ?? fuseState.requestedLength,
            bpm: fuseState.bpm,
          })}
        </span>
      </div>
    </div>
    <div class="preview-heading-tools">
      {#if !compact && onToggleCustomize}
        <div class="customize-control">
          <!-- While Customize docks in this stage the button that opened it
               reads Done and is the dock's one way out, so the dock keeps its
               width for the tabs and the result keeps its size. -->
          <PanelButton
            variant={customizeDocked ? "primary" : "secondary"}
            ariaLabel={customizeDocked
              ? undefined
              : t("shape_engine_customize_aria")}
            ariaPressed={customizeDocked ? undefined : customizeOpen}
            onclick={onToggleCustomize}
          >
            {#if customizeDocked}
              <i class="fas fa-check" aria-hidden="true"></i>
              {t("shape_engine_done")}
            {:else}
              <i class="fas fa-sliders" aria-hidden="true"></i>
              {t("shape_engine_customize")}
            {/if}
          </PanelButton>
        </div>
      {/if}
    </div>
  </header>

  <!-- First in reading order, as it is when it heads the page. -->
  {#if besideHeader}
    <div class="stage-side-header">{@render sideHeader?.()}</div>
  {/if}
  {#if compact}
    <div
      class="mobile-source-toolbar"
      aria-label={t("fuse_preview_source_controls_aria")}
    >
      <FuseSourceCard
        side="left"
        compactHero={true}
        toolbarOnly={true}
        {onBuildPath}
        {onEditPath}
        {onOpenSettings}
        onEditPairing={editPairing}
      />
      <FuseSourceCard
        side="right"
        compactHero={true}
        toolbarOnly={true}
        {onBuildPath}
        {onEditPath}
        {onOpenSettings}
        onEditPairing={editPairing}
      />
      {@render stageWord("center")}
    </div>
  {/if}

  <div
    class="frame-wrap"
    bind:clientWidth={wrapWidth}
    bind:clientHeight={wrapHeight}
  >
    <!-- Pointer and touch pause the result by tapping it. Keyboard and
         switch users get this button, out of sight until it has focus, so
         the canvas tap stays the only control a pointer sees. With reduced
         motion the result opens paused, and this is how it starts. -->
    {#if fuseState.previewSequence}
      <button
        type="button"
        class="stage-playback-key"
        onclick={() => fuseState.toggleClock()}
      >
        <i
          class="fas {fuseState.clockRunning ? 'fa-pause' : 'fa-play'}"
          aria-hidden="true"
        ></i>
        <span
          >{fuseState.clockRunning
            ? t("viewer_ui_pause")
            : t("viewer_ui_play")}</span
        >
      </button>
    {/if}
    <div class="preview-frame" role="img" aria-label={previewDescription}>
      {#if fuseState.previewSequence}
        <FuseAnimationPreview
          sequence={fuseState.previewSequence}
          currentStep={fuseState.currentStep}
          isPlaying={fuseState.clockRunning}
          decomposed={previewDecomposed}
          leader={redrawLeader}
          onToggle={() => fuseState.toggleClock()}
          onError={(failure) => fuseState.reportPreviewFailure(failure)}
        />
      {:else}
        <div class="preview-placeholder" aria-hidden="true">
          <span class="orbit orbit-blue"></span>
          <span class="orbit orbit-red"></span>
          <i class="fas fa-fire-flame-curved"></i>
        </div>
      {/if}
    </div>

    {#if !compact && fuseState.error}
      <div class="error-strip" role="alert">
        <p>{fuseState.statusMessage}</p>
        {#if fuseState.canRetry}
          <PanelButton
            variant="secondary"
            disabled={fuseState.isLoadingLength ||
              fuseState.pendingSide !== null}
            onclick={() => void fuseState.retry()}
          >
            <i class="fas fa-arrow-rotate-right" aria-hidden="true"></i>
            {t("fuse_action_retry")}
          </PanelButton>
        {/if}
      </div>
    {/if}
  </div>

  {#if customizeDocked}
    <FuseCustomizeDock
      onClose={closeCustomizeDock}
      bind:headNeed={dockHeadNeed}
      withDone={compact || !onToggleCustomize}
    />
  {/if}
  {#if compact && !customizeDocked}
    <FuseMobileControls
      {onOpenViewer}
      {onShare}
      {onSave}
      {onToggleCustomize}
      {customizeOpen}
    />
  {:else if !compact}
    <p
      id="fuse-action-status"
      class="sr-only"
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      {fuseState.statusMessage}
    </p>

    <!-- Playback pauses/resumes by tapping the canvas (tapToToggle + hover
         badge on FuseAnimationPreview). No standalone transport button — the
         app-wide direction is canvas-tap for play/pause. -->
    <div
      class="stage-controls"
      class:two-rows={controlsTwoRows}
      hidden={customizeDocked}
      bind:this={controlsEl}
      bind:clientHeight={controlsHeight}
    >
      <div class="bpm-compact">
        <Popover.Root bind:open={tempoOpen}>
          <Popover.Trigger>
            {#snippet child({ props })}
              <button
                {...props}
                class="tempo-trigger"
                type="button"
                disabled={!fuseState.previewSequence || fuseState.isFusing}
                aria-label={t("fuse_preview_tempo_aria", {
                  bpm: fuseState.bpm,
                })}
              >
                <span class="tempo-value">{fuseState.bpm}</span>
                <span class="tempo-unit">{t("fuse_preview_bpm_unit")}</span>
                <i class="fas fa-chevron-up" aria-hidden="true"></i>
              </button>
            {/snippet}
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="top"
              align="center"
              sideOffset={10}
              collisionPadding={12}
              class="fuse-tempo-popover"
            >
              <BpmChips
                bpm={fuseState.bpm}
                variant="full"
                onBpmChange={(value) => fuseState.setBpm(value)}
              />
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>

      <div class="result-actions" aria-label={t("fuse_result_actions_aria")}>
        <div class="viewer-slot">
          <PanelButton
            variant="secondary"
            fullWidth={true}
            disabled={!fuseState.canFuse || fuseState.isFusing}
            ariaBusy={fuseState.isFusing}
            onclick={() => void onOpenViewer()}
          >
            <i
              class="fas {fuseState.isFusing
                ? 'fa-spinner fa-spin'
                : 'fa-expand'}"
              aria-hidden="true"
            ></i>
            {fuseState.isFusing
              ? t("fuse_preview_opening_viewer")
              : t("fuse_preview_open_viewer")}
          </PanelButton>
        </div>
        <div class="save-slot">
          <PanelButton
            variant="secondary"
            fullWidth={true}
            disabled={!fuseState.canFuse}
            saveShortcut={true}
            onclick={() => void onSave()}
          >
            <i class="fas fa-bookmark" aria-hidden="true"></i>
            {t("fuse_preview_save_result")}
          </PanelButton>
        </div>
        <div class="share-slot">
          <PanelButton
            variant="secondary"
            fullWidth={true}
            disabled={!fuseState.canFuse}
            onclick={() => void onShare()}
          >
            <i class="fas fa-share-nodes" aria-hidden="true"></i>
            {t("fuse_action_share")}
          </PanelButton>
        </div>
      </div>
    </div>
  {/if}
</section>

<style>
  /* bits-ui portals this content to the body end; without an explicit z-index
     it renders under the app chrome and reads as "the popover won't open".
     Matches PracticeBar's .pb-bpm-pop fix. */
  :global(.fuse-tempo-popover) {
    --min-touch-target: 48px;
    z-index: var(--z-dropdown, 1000);
    width: min(22rem, calc(100vw - 1.5rem));
    padding: 14px;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: 16px;
    background:
      linear-gradient(
        var(--theme-panel-bg, rgba(12, 14, 22, 0.96)),
        var(--theme-panel-bg, rgba(12, 14, 22, 0.96))
      ),
      color-mix(in srgb, var(--theme-text, white) 8%, black);
  }

  .preview-stage {
    grid-area: preview;
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--settings-spacing-md, 14px);
    min-width: 0;
    padding: var(--settings-spacing-md, 16px);
    overflow: hidden;
    border: 1px solid
      color-mix(
        in srgb,
        var(--semantic-warning, #f97316) 35%,
        var(--theme-stroke)
      );
    border-radius: var(--settings-radius-lg, 20px);
    background: var(--theme-panel-bg, rgba(12, 14, 22, 0.96));
    container: fuse-preview / inline-size;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    clip-path: inset(50%);
    white-space: nowrap;
    border: 0;
  }

  .preview-stage.compact {
    height: 100%;
    min-height: 0;
    gap: var(--settings-spacing-sm, 8px);
    padding: var(--settings-spacing-sm, 8px);
    border-color: color-mix(
      in srgb,
      var(--semantic-warning, #f97316) 42%,
      var(--theme-stroke)
    );
    border-radius: var(--settings-radius-lg, 18px);
    background: var(--theme-panel-bg);
  }

  .preview-stage.compact .preview-heading {
    display: none;
  }

  .compact .frame-wrap {
    flex: 1 1 0;
    min-height: 0;
  }

  /* A short landscape slot has width to spare and no height. Stacking the two
     control rows under the result left it a strip about 116px tall at 960x412;
     beside it, the result keeps the full height under the source toolbar. */
  .preview-stage.side-controls {
    display: grid;
    grid-template-columns: minmax(0, 1fr) clamp(240px, 32cqw, 340px);
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas:
      "toolbar toolbar"
      "frame controls";
  }

  .side-controls .mobile-source-toolbar {
    grid-area: toolbar;
  }

  .side-controls .frame-wrap {
    grid-area: frame;
    min-height: 0;
  }

  .side-controls :global(.mobile-controls) {
    grid-area: controls;
    align-content: center;
  }

  /* The page's switch joins the controls beside the result, the two centred
     together in the column, and its own row's height goes to the result. */
  .preview-stage.side-controls.side-header {
    grid-template-rows: auto minmax(0, 1fr) auto auto minmax(0, 1fr);
    grid-template-areas:
      "toolbar toolbar"
      "frame ."
      "frame header"
      "frame controls"
      "frame .";
  }

  .stage-side-header {
    grid-area: header;
    display: flex;
    flex-direction: column;
    gap: var(--settings-spacing-sm, 8px);
    min-width: 0;
  }

  /* The Customize dock changes how the result looks, so the result gets the
     room the paths' own row takes until Done. */
  .compact.customize-docked .mobile-source-toolbar {
    display: none;
  }

  /* The dock needs about 215px of height under its header. Beside a short
     landscape result it takes the full height, and a wider column for four
     tiles across, never narrower than its own header (the tabs whole and
     Done's check). */
  .preview-stage.side-controls.customize-docked {
    grid-template-columns:
      minmax(0, 1fr)
      max(clamp(280px, 44cqw, 400px), var(--dock-head-need, 0px));
    grid-template-rows: minmax(0, 1fr);
    grid-template-areas: "frame controls";
  }

  .side-controls :global(.customize-dock) {
    grid-area: controls;
    height: 100%;
  }

  /* With Customize open the switch stays at the column's top, over the dock. */
  .preview-stage.side-controls.side-header.customize-docked {
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas:
      "frame header"
      "frame controls";
  }

  /* A stacked desktop stage (paths above, preview below) is wide and short:
     under the result the dock left it a 72px square at 1029x1172. Beside it,
     the result keeps the stage's height and the dock gets the same height,
     with the tempo, viewer, save and share row away until Done. A stage
     standing beside the paths is tall instead, and there the dock stays under
     the result (dock-under, chosen in the script by the bigger result). */
  .preview-stage.customize-docked:not(.compact, .dock-under) {
    display: grid;
    grid-template-columns:
      minmax(0, 1fr)
      var(--dock-beside-width, clamp(300px, 42cqw, 440px));
    grid-template-rows: auto minmax(0, 1fr);
    grid-template-areas:
      "heading heading"
      "frame dock";
  }

  .preview-stage.customize-docked:not(.compact, .dock-under) .preview-heading {
    grid-area: heading;
  }

  .preview-stage.customize-docked:not(.compact, .dock-under) .frame-wrap {
    grid-area: frame;
    min-height: 0;
  }

  .preview-stage.customize-docked:not(.compact, .dock-under)
    :global(.customize-dock) {
    grid-area: dock;
    height: 100%;
    min-height: 0;
  }

  /* While Customize docks or undocks (FuseLayout's toggleCustomize), the page
     snaps to its new arrangement under its moving layers: the frame and the
     result glide to their new boxes, the solos and a phone's path row fade out
     or in, and on a phone the button row and the dock trade one slot, the dock
     rising out of the row like a drawer. Only one of the two is ever rendered,
     so they share a name. On a wide stage the dock opens beside the result
     instead, so it fades in there and the tempo row under the result is not
     part of it. */
  :global(html.fuse-customize-motion) .preview-frame {
    view-transition-name: fuse-customize-frame;
  }

  :global(html.fuse-customize-motion)
    .preview-stage
    :global(.fuse-animation-preview > .preview-unit > .canvas-wrap) {
    view-transition-name: fuse-customize-hero;
  }

  :global(html.fuse-customize-motion) .preview-stage :global(.split-canvases) {
    view-transition-name: fuse-customize-solos;
  }

  :global(html.fuse-customize-motion) .mobile-source-toolbar {
    view-transition-name: fuse-customize-paths;
  }

  :global(html.fuse-customize-motion) .preview-stage :global(.mobile-controls),
  :global(html.fuse-customize-motion) .preview-stage :global(.customize-dock) {
    view-transition-name: fuse-customize-slot;
  }

  :global(
    html.fuse-customize-motion::view-transition-group(fuse-customize-frame)
  ),
  :global(
    html.fuse-customize-motion::view-transition-group(fuse-customize-hero)
  ),
  :global(
    html.fuse-customize-motion::view-transition-group(fuse-customize-solos)
  ),
  :global(
    html.fuse-customize-motion::view-transition-group(fuse-customize-slot)
  ) {
    animation-duration: var(--duration-emphasis);
    animation-timing-function: var(--ease-in-out);
  }

  /* The frame is an empty box once its contents have their own layers, so it
     stretches to its new size rather than keeping its old height. */
  :global(
    html.fuse-customize-motion::view-transition-old(fuse-customize-frame)
  ),
  :global(
    html.fuse-customize-motion::view-transition-new(fuse-customize-frame)
  ) {
    height: 100%;
    object-fit: fill;
    animation-duration: var(--duration-emphasis);
  }

  /* The slot keeps both pictures at their own size, pinned to its bottom edge
     and cut to its box, so the dock is uncovered from the button row upward
     instead of being squashed into the row's height. */
  :global(
    html.fuse-customize-motion::view-transition-image-pair(fuse-customize-slot)
  ) {
    overflow: clip;
  }

  :global(html.fuse-customize-motion::view-transition-old(fuse-customize-slot)),
  :global(
    html.fuse-customize-motion::view-transition-new(fuse-customize-slot)
  ) {
    inset-block: auto 0;
    animation-duration: var(--duration-emphasis);
  }

  .stage-controls[hidden] {
    display: none;
  }

  .mobile-source-toolbar {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    flex: 0 0 auto;
    gap: 4px var(--settings-spacing-sm, 8px);
    min-width: 0;
  }

  /* On a phone held upright the word has a line of its own under the two
     paths. Where there is room it stands between them and costs no height. */
  .mobile-source-toolbar .stage-word {
    --word-size: 24px;
    grid-column: 1 / -1;
  }

  @container fuse-preview (min-width: 600px) {
    .mobile-source-toolbar {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.1fr) minmax(0, 1fr);
      align-items: center;
    }

    .mobile-source-toolbar > :global(.source-card:last-of-type) {
      grid-column: 3;
      grid-row: 1;
    }

    .mobile-source-toolbar .stage-word {
      --word-size: 28px;
      grid-column: 2;
      grid-row: 1;
    }
  }

  .stage-word {
    min-width: 0;
    height: var(--word-size, 28px);
  }

  .mobile-source-toolbar :global(.source-card) {
    grid-area: auto;
  }

  h3 {
    margin: 0;
  }

  .preview-heading {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--settings-spacing-md, 12px);
    min-width: 0;
  }

  /* Two lines, the word over what the panel is and how long it runs, in the
     height of the buttons beside them. */
  .preview-title {
    --word-size: 26px;
    display: grid;
    gap: 4px;
    flex: 1 1 0;
    min-width: 0;
  }

  @container fuse-preview (min-width: 1200px) {
    .preview-title {
      --word-size: 36px;
    }
  }

  /* One line. The length and tempo drop out of it when the panel's name leaves
     them no room. */
  .preview-caption {
    display: flex;
    flex-wrap: wrap;
    column-gap: var(--settings-spacing-sm, 10px);
    height: 18px;
    overflow: hidden;
    line-height: 18px;
  }

  .preview-heading-tools {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: var(--settings-spacing-sm, 10px);
  }

  .customize-control {
    flex: 0 0 auto;
  }

  .customize-control :global(.panel-btn) {
    min-height: var(--min-touch-target, 44px);
    padding: 8px 14px;
    border-radius: var(--settings-radius-md, 12px);
    white-space: nowrap;
  }

  /* The stage has no filled button: Regenerate, on each path's row, is the
     page's one loud control. Open viewer builds the combined sequence and
     opens it where it can be played, saved, shared and exported; Save result,
     Share and Customize sit with it in the quiet tier: no fill, faint outline,
     dimmer words. */
  .customize-control :global(.panel-btn),
  .viewer-slot :global(.panel-btn),
  .save-slot :global(.panel-btn),
  .share-slot :global(.panel-btn) {
    border-color: color-mix(in srgb, var(--theme-stroke) 60%, transparent);
    background: transparent;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.7));
  }

  .customize-control :global(.panel-btn:hover:not(:disabled)),
  .viewer-slot :global(.panel-btn:hover:not(:disabled)),
  .save-slot :global(.panel-btn:hover:not(:disabled)),
  .share-slot :global(.panel-btn:hover:not(:disabled)) {
    border-color: var(--theme-stroke);
    background: var(--theme-card-bg);
    color: var(--theme-text, #fff);
  }

  /* While Customize is open beside the result, its button stays lit
     so it reads as the way to put the panel away. */
  .customize-control :global(.panel-btn[aria-pressed="true"]) {
    border-color: color-mix(in srgb, var(--theme-accent) 55%, transparent);
    background: color-mix(in srgb, var(--theme-accent) 14%, transparent);
    color: var(--theme-text, #fff);
  }

  .preview-heading h3 {
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
    line-height: inherit;
    white-space: nowrap;
  }

  /* No room beside the name: out of the way, and not read. */
  .preview-meta.dropped {
    position: absolute;
    visibility: hidden;
  }

  .preview-meta {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.62));
    font-size: var(--font-size-compact, 12px);
    font-variant-numeric: tabular-nums;
    font-weight: 700;
    white-space: nowrap;
  }

  /* The frame track is the size container FuseAnimationPreview measures, in
     every layout: it holds still while the frame inside it changes shape. */
  /* Left and Right are the performer's hands, not reading order: the Left
     chip stays over the Left inset in a right-to-left language too, and its
     menu opens on the screen. What is inside each chip keeps the page's
     direction. */
  .mobile-source-toolbar {
    direction: ltr;
  }

  :global(:root[dir="rtl"]) .mobile-source-toolbar > :global(*) {
    direction: rtl;
  }

  .stage-playback-key {
    position: absolute;
    z-index: 5;
    top: 8px;
    left: 8px;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-height: var(--min-touch-target, 44px);
    padding: 0 14px;
    border: 1px solid var(--theme-stroke-strong, rgba(255, 255, 255, 0.28));
    border-radius: var(--settings-radius-sm, 8px);
    background: var(--theme-panel-elevated-bg, rgba(20, 20, 28, 0.94));
    color: var(--theme-text, #fff);
    font-size: var(--font-size-min, 14px);
    font-weight: 650;
    cursor: pointer;
    /* Out of sight, still in the Tab order, until it has focus. */
    clip-path: inset(50%);
    opacity: 0;
    pointer-events: none;
  }

  .stage-playback-key:focus-visible {
    clip-path: none;
    opacity: 1;
    pointer-events: auto;
    outline: 2px solid var(--theme-text, #fff);
    outline-offset: 2px;
  }

  .frame-wrap {
    container: fuse-frame / size;
    position: relative;
    display: flex;
    flex: 1 1 300px;
    min-width: 0;
    min-height: 260px;
  }

  .preview-frame {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-radius: var(--settings-radius-lg, 18px);
    background: color-mix(in srgb, var(--theme-card-bg, #161821) 76%, black);
  }

  /* Wide tiers recompose Fuse; they do not enlarge its type or controls
     (4k-native-layout). Only the stage's breathing room grows here. */
  @container fuse (min-width: 1680px) and (min-height: 900px) {
    .preview-stage {
      padding: 20px;
    }
  }

  @container fuse (min-width: 2600px) and (min-height: 1400px) {
    .preview-stage {
      gap: var(--settings-spacing-lg, 20px);
      padding: 28px;
    }

    .stage-controls {
      gap: var(--settings-spacing-md, 14px);
    }
  }

  .error-strip {
    position: absolute;
    inset-inline: 10px;
    bottom: 10px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--settings-spacing-sm, 8px);
    min-height: var(--min-touch-target, 48px);
    padding: 6px 6px 6px 12px;
    border: 1px solid
      color-mix(in srgb, var(--semantic-error, #fca5a5) 42%, transparent);
    border-radius: var(--settings-radius-md, 12px);
    background: color-mix(
      in srgb,
      var(--semantic-error, #fca5a5) 12%,
      var(--theme-panel-bg, #161821)
    );
  }

  .error-strip p {
    margin: 0;
    color: var(--semantic-error, #fca5a5);
    font-size: var(--font-size-min, 14px);
    line-height: 1.3;
  }

  .preview-placeholder {
    position: relative;
    display: grid;
    place-items: center;
    width: min(54%, 220px);
    aspect-ratio: 1;
    color: var(--semantic-warning, #f97316);
    font-size: clamp(1.8rem, 6cqw, 3.1rem);
  }

  .preview-placeholder i {
    opacity: 0.62;
  }

  .orbit {
    position: absolute;
    inset: 12%;
    border: 2px solid var(--orbit-color);
    border-radius: 50%;
    opacity: 0.35;
  }

  .orbit-blue {
    --orbit-color: var(--prop-blue, #2196f3);
    transform: translateX(-12%);
  }

  .orbit-red {
    --orbit-color: var(--prop-red, #f44336);
    transform: translateX(12%);
  }

  .stage-controls {
    display: grid;
    grid-template-columns: clamp(110px, 14cqw, 180px) minmax(0, 1fr);
    align-items: center;
    gap: var(--settings-spacing-sm, 10px);
    min-height: var(--min-touch-target, 44px);
  }

  /* With the standalone play/pause button gone (canvas-tap owns playback), the
     tempo control claims the freed width: it grows to a sane cap so BPM reads
     as a real control, while the Fuse button keeps the larger share and
     absorbs any remainder — prominent BPM, no leftover gap. */
  .bpm-compact {
    display: flex;
    width: 100%;
    min-width: 110px;
  }

  .result-actions {
    display: grid;
    grid-template-columns: minmax(max-content, 1.35fr) repeat(
        2,
        minmax(max-content, 1fr)
      );
    gap: var(--settings-spacing-sm, 10px);
    min-width: 0;
  }

  .share-slot,
  .save-slot,
  .viewer-slot {
    min-width: 0;
  }

  .result-actions :global(.panel-btn) {
    min-width: 0;
    min-height: 54px;
    padding-inline: clamp(8px, 1.2cqw, 16px);
    border-radius: 16px;
    white-space: nowrap;
  }

  /* Really-big desktop: keep tempo visible beside a capped result action
     cluster. The previous rule hid the only BPM control at this width. */
  @container fuse (min-width: 1500px) {
    .stage-controls {
      grid-template-columns: 220px minmax(0, 1fr);
    }

    .result-actions {
      width: min(100%, 960px);
      margin-left: auto;
    }
  }

  /* A narrow result pane gives the next step its own row, then keeps tempo,
     save, and sharing equally readable beneath it. The script decides when:
     the pane is narrower than the four buttons side by side at their own
     widths in this language. */
  .stage-controls.two-rows {
    grid-template-columns: 110px repeat(2, minmax(max-content, 1fr));
    grid-template-areas:
      "viewer viewer viewer"
      "tempo save share";
  }

  .two-rows .bpm-compact {
    grid-area: tempo;
  }

  .two-rows .result-actions {
    display: contents;
  }

  .two-rows .save-slot {
    grid-area: save;
  }

  .two-rows .viewer-slot {
    grid-area: viewer;
  }

  .two-rows .share-slot {
    grid-area: share;
  }

  .tempo-trigger {
    display: grid;
    grid-template-columns: auto auto auto;
    align-items: baseline;
    justify-content: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
    min-height: var(--min-touch-target, 44px);
    padding: 10px clamp(6px, 1cqw, 16px);
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.14));
    border-radius: var(--settings-radius-md, 12px);
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.055));
    color: var(--theme-text, #fff);
    cursor: pointer;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .tempo-trigger:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .tempo-trigger:focus-visible {
    outline: 2px solid var(--theme-accent, currentColor);
    outline-offset: 2px;
  }

  .tempo-value {
    font-size: 1.15rem;
    font-variant-numeric: tabular-nums;
    font-weight: 800;
  }

  .tempo-unit,
  .tempo-trigger i {
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.6));
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
  }

  .tempo-trigger i {
    font-size: var(--font-size-compact, 12px);
  }

  @media (hover: hover) and (pointer: fine) {
    .tempo-trigger:hover:not(:disabled) {
      border-color: var(--theme-stroke-strong, rgba(255, 255, 255, 0.24));
      background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.09));
    }
  }

  @container fuse (max-width: 599px) {
    .preview-stage {
      padding: 14px;
    }

    .result-actions {
      grid-template-columns: minmax(0, 1fr);
    }

    .frame-wrap {
      flex-basis: 260px;
      min-height: 240px;
    }
  }

  /* One-page fit layout (mirrors FuseLayout's fr-row condition). The base
     stack is already canvas-on-top / control-bar-on-bottom: frame-wrap
     flex:1 eats the free height and pushes the control row to the bottom,
     the frame's grid background fills the full width (props center in it,
     so it reads as a wide grid, not empty gutters), and the Fuse button
     action cluster stretches across the bar. All this rule does is let
     the stage shrink into its fr row — min-height:0, which must NOT leak to
     the scroll layouts where a zero minimum collapses the grid row. */
  @container fuse (min-width: 600px) and (min-height: 600px) {
    .preview-stage:not(.compact),
    .preview-stage:not(.compact) .frame-wrap {
      min-height: 0;
    }

    /* The result renders square. With the hands' insets showing, the frame
       takes the whole track and the square sits in its middle, the insets in
       the track's top corners. While the Customize dock has taken the insets'
       room, the frame holds square and is centred in the track. */
    .preview-stage:not(.compact) .frame-wrap {
      align-items: center;
      justify-content: center;
    }

    .preview-stage:not(.compact) .preview-frame {
      flex: 0 0 auto;
      width: min(100cqw, 100cqh);
      height: min(100cqw, 100cqh);
    }

    .preview-stage.decomposed:not(.compact) .preview-frame {
      width: 100cqw;
      height: 100cqh;
    }
  }

  @container fuse (min-width: 1100px) {
    .preview-stage {
      padding: clamp(16px, 1.4cqw, 24px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .tempo-trigger {
      transition: none;
    }
  }
</style>
