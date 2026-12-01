<script lang="ts">
  import { tick } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import {
    postCanvasOf,
    postOutputSize,
    updateItem,
  } from "@austencloud/video-editor/core";
  import { tkaEditorOf } from "./tka-editor-context";
  import type { VideoEditorState } from "@austencloud/video-editor";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import ValueSlider from "#lib/shared/ui/components/ValueSlider.svelte";
  import {
    createDestinationFade,
    growFade,
  } from "#lib/shared/transitions/motion.js";
  import type { PostAnimationItem } from "#lib/shared/post-studio-plugin/index.js";
  import { performerName } from "#lib/shared/post-studio-plugin/tunnel-performers.js";
  import { panelLiftLayout } from "#lib/shared/media-composition/domain/post-panel-lift.js";
  import {
    splitCastLayout,
    splitsByPerformer,
    type SplitCastLayout,
  } from "#lib/shared/media-composition/domain/post-animation-split-cast.js";
  import PostSplitPerformerTool from "./PostSplitPerformerTool.svelte";
  import {
    POST_SPLIT_DEFAULT_FLASH,
    POST_SPLIT_DEFAULT_OPEN_SECONDS,
    POST_SPLIT_DEFAULT_STYLE,
    POST_SPLIT_MAX_DROP,
    POST_SPLIT_MAX_FLASH,
    POST_SPLIT_MAX_MIDDLE,
    POST_SPLIT_MAX_MOVE_SECONDS,
    POST_SPLIT_MAX_SCALE,
    POST_SPLIT_MAX_SPREAD,
    POST_SPLIT_MIN_MIDDLE,
    POST_SPLIT_MIN_MOVE_SECONDS,
    POST_SPLIT_MIN_SCALE,
    POST_SPLIT_STYLES,
    POST_SPLIT_THREE_DEFAULTS,
    splitFitScale,
    splitSpreadOf,
    type PostAnimationSplit,
    type PostSplitHandLook,
    type PostSplitStyle,
  } from "#lib/shared/media-composition/domain/post-animation-split.js";

  /**
   * The animation clip's "Split hands" panel: on or off, when the hands part
   * and rejoin (each settable from the playhead), how long the opening takes,
   * its style, the flash, spread and size, and whether the single canvas
   * stays in the middle (three across). A clip with more than one performer
   * may part into its people instead; each of them then has a tab of their
   * own for their hands, and Hands says how everyone's are laid out. The
   * tabs keep every page short enough to see whole. Every change is an
   * ordinary item edit, so the preview shows it at once.
   */
  let {
    editor,
    item,
    locked,
  }: {
    editor: VideoEditorState;
    item: PostAnimationItem;
    locked: boolean;
  } = $props();

  /** Slider steps: a frame at 30 fps for times, hundredths for the rest. */
  const TIME_STEP = 1 / 30;
  const SHARE_STEP = 0.01;
  /** The longest opening the slider offers; the data allows more. */
  const SLIDER_MAX_MOVE_SECONDS = Math.min(3, POST_SPLIT_MAX_MOVE_SECONDS);

  const split = $derived(item.split ?? null);
  /** How many people the clip draws: one, for a clip drawing only one. */
  const performers = $derived(
    item.part?.performer === undefined ? 1 + (item.followers?.length ?? 0) : 1
  );
  const byPeople = $derived(splitsByPerformer(split, performers));
  type Mode = "off" | "hands" | "people";
  const mode = $derived<Mode>(!split ? "off" : byPeople ? "people" : "hands");
  /** The tab showing: the times, the look, or one performer by their place. */
  let tab = $state("times");
  const performer = $derived(
    byPeople && /^\d+$/.test(tab) && Number(tab) < performers
      ? Number(tab)
      : null
  );
  const page = $derived.by(() => {
    if (performer !== null) return `${performer}`;
    if (tab === "hands" && byPeople && split?.hands?.length) return "hands";
    return tab === "look" ? "look" : "times";
  });
  /** The playhead on the clip's own clock, kept inside the clip. */
  const playhead = $derived(
    Math.min(item.duration, Math.max(0, editor.previewSeconds - item.start))
  );
  /** The size a split without its own draws at in this clip's box. */
  const fittedScale = $derived.by(() => {
    const frame = postOutputSize(postCanvasOf(editor.project));
    return splitFitScale(
      item.box.width * frame.width,
      item.box.height * frame.height,
      tkaEditorOf(editor)?.sequence?.gridMode
    );
  });
  /** Where the people and their hands sit, for the sizes not set yet. */
  const castLayout = $derived.by(() => {
    if (!split || !byPeople) return null;
    const frame = postOutputSize(postCanvasOf(editor.project));
    const width = item.box.width * frame.width;
    const height = item.box.height * frame.height;
    const { canvas } = panelLiftLayout(
      { width, height },
      item.panelLift,
      split.openAt + split.openSeconds
    );
    return splitCastLayout(split, performers, {
      width,
      height,
      canvasY: canvas.y,
      canvasSize: canvas.size,
      gridMode: tkaEditorOf(editor)?.sequence?.gridMode,
    });
  });
  const middleSize = $derived(
    split?.middle ?? castLayout?.middle ?? POST_SPLIT_THREE_DEFAULTS.middle
  );
  const sideSpread = $derived(
    split && castLayout
      ? Math.max(...castLayout.people.map(({ x }) => Math.abs(x)))
      : split
        ? splitSpreadOf(split)
        : 0
  );
  const sideSize = $derived(
    split?.scale ??
      castLayout?.people[0]?.scale ??
      (split?.three ? POST_SPLIT_THREE_DEFAULTS.scale : fittedScale)
  );
  const handSpread = $derived(
    Math.max(
      0,
      ...(castLayout?.hands ?? []).flatMap(({ left, right }) => [
        Math.abs(left.x),
        Math.abs(right.x),
      ])
    )
  );
  const seconds = (value: number) => `${value.toFixed(2)} s`;
  const percent = (value: number) => `${Math.round(value * 100)}%`;

  function commit(next: PostAnimationSplit | null, field: string): void {
    if (locked) return;
    const id = item.id;
    editor.editSetting(`${id}:split:${field}`, (project, ctx) =>
      updateItem(project, id, { split: next }, ctx)
    );
  }
  function patch(change: Partial<PostAnimationSplit>, field: string): void {
    if (!split) return;
    commit({ ...split, ...change }, field);
  }
  /** How every person's hands are laid out, set once for everyone. */
  function patchHands(change: Partial<PostSplitHandLook>, field: string): void {
    if (!split) return;
    patch({ handLook: { ...split.handLook, ...change } }, `handLook:${field}`);
  }
  /** Parted into hands or people, keeping the times, style and flash. */
  function setMode(next: Mode): void {
    if (next === "off") return commit(null, "on");
    const current = split ?? {
      openAt: playhead,
      openSeconds: POST_SPLIT_DEFAULT_OPEN_SECONDS,
    };
    commit(next === "people" ? intoPeople(current) : intoHands(current), "on");
  }
  /** The people take their sizes from the box, so hands' sizes go. */
  function intoPeople(current: PostAnimationSplit): PostAnimationSplit {
    if (current.by === "performer") return current;
    const { middle: _m, scale: _sc, spread: _sp, ...rest } = current;
    return { ...rest, by: "performer", three: true };
  }
  function intoHands(current: PostAnimationSplit): PostAnimationSplit {
    if (current.by !== "performer") return current;
    const { by: _by, hands: _hands, handLook: _look, ...rest } = current;
    return withLayout(rest, Boolean(rest.three));
  }
  /**
   * Three across writes its own layout, since the two-apart sizes do not
   * fit three in a row; going back to two apart drops it for the fitted
   * defaults. Split by performer, both are fitted.
   */
  function withLayout(
    current: PostAnimationSplit,
    three: boolean
  ): PostAnimationSplit {
    const {
      three: _three,
      middle: _middle,
      scale: _scale,
      spread: _spread,
      ...rest
    } = current;
    if (!three) return rest;
    return rest.by === "performer"
      ? { ...rest, three: true }
      : { ...rest, three: true, ...POST_SPLIT_THREE_DEFAULTS };
  }
  function withoutClose(current: PostAnimationSplit): PostAnimationSplit {
    const { closeAt: _at, closeSeconds: _seconds, ...rest } = current;
    return rest;
  }

  const STYLE_LABEL: Record<PostSplitStyle, () => string> = {
    glide: () => t("post_editor_split_glide"),
    spring: () => t("post_editor_split_spring"),
    peel: () => t("post_editor_split_peel"),
    echo: () => t("post_editor_split_echo"),
  };

  /** A tab's rows dip in where the last tab's were. */
  let rows = $state<HTMLElement | null>(null);
  let rowsFade: ReturnType<typeof createDestinationFade> | null = null;
  $effect(() => {
    if (!rows) return;
    const fade = createDestinationFade(rows);
    rowsFade = fade;
    return () => {
      fade.destroy();
      rowsFade = null;
    };
  });
  async function showTab(value: string): Promise<void> {
    tab = value;
    await tick();
    rowsFade?.play();
  }
</script>

<div class="panel">
  {#if !byPeople}
    <p class="hint" transition:growFade>
      {item.part?.hand
        ? t("post_editor_split_ignored")
        : t("post_editor_split_hands_hint")}
    </p>
  {/if}
  <div class="heads">
    <SegmentedControl
      color="accent"
      density="compact"
      options={performers > 1
        ? [
            {
              value: "off",
              label: t("post_editor_split_off"),
              disabled: locked,
            },
            {
              value: "hands",
              label: t("post_editor_split_by_hand"),
              disabled: locked,
            },
            {
              value: "people",
              label: t("post_editor_split_people"),
              disabled: locked,
            },
          ]
        : [
            {
              value: "off",
              label: t("post_editor_split_off"),
              disabled: locked,
            },
            {
              value: "hands",
              label: t("post_editor_split_on"),
              disabled: locked,
            },
          ]}
      value={mode}
      onchange={(value) => setMode(value as Mode)}
      ariaLabel={t("post_editor_tool_split_hands")}
    />
    {#if split}
      <div transition:growFade>
        <SegmentedControl
          color="accent"
          semantics="tabs"
          density="compact"
          columns={byPeople && performers > 3 ? 4 : undefined}
          options={[
            { value: "times", label: t("post_editor_tool_timing") },
            { value: "look", label: t("post_editor_tool_look") },
            ...Array.from(
              { length: byPeople ? performers : 0 },
              (_, index) => ({
                value: `${index}`,
                label: performerName(index, performers),
              })
            ),
            ...(byPeople
              ? [
                  {
                    value: "hands",
                    label: t("post_editor_split_by_hand"),
                    disabled: !split.hands?.length,
                  },
                ]
              : []),
          ]}
          value={page}
          onchange={(value) => void showTab(value)}
          ariaLabel={t("post_editor_split_pages")}
        />
      </div>
    {/if}
  </div>
  {#if split}
    <div class="rows" bind:this={rows} transition:growFade>
      {#if performer !== null}
        <PostSplitPerformerTool
          {split}
          {performer}
          {playhead}
          duration={item.duration}
          {locked}
          oncommit={commit}
        />
      {:else if page === "hands" && castLayout}
        {@render hands(castLayout)}
      {:else if page === "look"}
        {@render look(split)}
      {:else}
        {@render times(split)}
      {/if}
    </div>
  {/if}
</div>

{#snippet times(split: PostAnimationSplit)}
  <div class="rows move">
    <ValueSlider
      label={t("post_editor_split_opens_at")}
      value={split.openAt}
      min={0}
      max={item.duration}
      step={TIME_STEP}
      format={seconds}
      disabled={locked}
      onchange={(openAt) => patch({ openAt }, "openAt")}
    />
    <PanelButton
      disabled={locked}
      onclick={() => patch({ openAt: playhead }, "openAt")}
    >
      {t("post_editor_split_set_playhead")}
    </PanelButton>
    <ValueSlider
      label={t("post_editor_split_open_length")}
      value={split.openSeconds}
      min={POST_SPLIT_MIN_MOVE_SECONDS}
      max={SLIDER_MAX_MOVE_SECONDS}
      step={SHARE_STEP}
      format={seconds}
      disabled={locked}
      onchange={(openSeconds) => patch({ openSeconds }, "openSeconds")}
    />
  </div>
  <PanelButton
    disabled={locked}
    onclick={() =>
      split.closeAt === undefined
        ? patch({ closeAt: playhead }, "closeAt")
        : commit(withoutClose(split), "closeAt")}
  >
    {split.closeAt === undefined
      ? t("post_editor_split_close_here")
      : t("post_editor_split_stays_apart")}
  </PanelButton>
  {#if split.closeAt !== undefined}
    <div class="rows move" transition:growFade>
      <ValueSlider
        label={t("post_editor_split_closes_at")}
        value={split.closeAt}
        min={0}
        max={item.duration}
        step={TIME_STEP}
        format={seconds}
        disabled={locked}
        onchange={(closeAt) => patch({ closeAt }, "closeAt")}
      />
      <PanelButton
        disabled={locked}
        onclick={() => patch({ closeAt: playhead }, "closeAt")}
      >
        {t("post_editor_split_set_playhead")}
      </PanelButton>
      <ValueSlider
        label={t("post_editor_split_close_length")}
        value={split.closeSeconds ?? split.openSeconds}
        min={POST_SPLIT_MIN_MOVE_SECONDS}
        max={SLIDER_MAX_MOVE_SECONDS}
        step={SHARE_STEP}
        format={seconds}
        disabled={locked}
        onchange={(closeSeconds) => patch({ closeSeconds }, "closeSeconds")}
      />
    </div>
  {/if}
{/snippet}

{#snippet look(split: PostAnimationSplit)}
  <div class="wide">
    <SegmentedControl
      color="accent"
      density="compact"
      options={POST_SPLIT_STYLES.map((style) => ({
        value: style,
        label: STYLE_LABEL[style](),
        disabled: locked,
      }))}
      value={split.style ?? POST_SPLIT_DEFAULT_STYLE}
      onchange={(style) => patch({ style: style as PostSplitStyle }, "style")}
      ariaLabel={t("post_editor_split_style")}
    />
  </div>
  <div class="wide">
    <SegmentedControl
      color="accent"
      density="compact"
      options={[
        {
          value: "two",
          label: t("post_editor_split_two_apart"),
          disabled: locked,
        },
        {
          value: "three",
          label: t("post_editor_split_three_across"),
          disabled: locked,
        },
      ]}
      value={split.three ? "three" : "two"}
      onchange={(value) =>
        commit(withLayout(split, value === "three"), "three")}
      ariaLabel={t("post_editor_split_layout")}
    />
  </div>
  <ValueSlider
    label={t("post_editor_split_flash")}
    value={split.flash ?? POST_SPLIT_DEFAULT_FLASH}
    min={0}
    max={POST_SPLIT_MAX_FLASH}
    step={SHARE_STEP}
    format={percent}
    disabled={locked || (split.style ?? POST_SPLIT_DEFAULT_STYLE) === "glide"}
    onchange={(flash) => patch({ flash }, "flash")}
  />
  <ValueSlider
    label={split.three
      ? t("post_editor_split_side_spread")
      : t("post_editor_split_spread")}
    value={sideSpread}
    min={0}
    max={POST_SPLIT_MAX_SPREAD}
    step={SHARE_STEP}
    format={percent}
    disabled={locked}
    onchange={(spread) => patch({ spread }, "spread")}
  />
  <ValueSlider
    label={split.three
      ? t("post_editor_split_side_size")
      : t("post_editor_split_size")}
    value={sideSize}
    min={POST_SPLIT_MIN_SCALE}
    max={POST_SPLIT_MAX_SCALE}
    step={SHARE_STEP}
    format={percent}
    disabled={locked}
    onchange={(scale) => patch({ scale }, "scale")}
  />
  {#if split.three}
    <div transition:growFade>
      <ValueSlider
        label={t("post_editor_split_middle_size")}
        value={middleSize}
        min={POST_SPLIT_MIN_MIDDLE}
        max={POST_SPLIT_MAX_MIDDLE}
        step={SHARE_STEP}
        format={percent}
        disabled={locked}
        onchange={(middle) => patch({ middle }, "middle")}
      />
    </div>
  {/if}
{/snippet}

{#snippet hands(layout: SplitCastLayout)}
  <div class="wide">
    <SegmentedControl
      color="accent"
      density="compact"
      options={[
        {
          value: "stays",
          label: t("post_editor_split_person_stays"),
          disabled: locked,
        },
        {
          value: "away",
          label: t("post_editor_split_person_gives_way"),
          disabled: locked,
        },
      ]}
      value={layout.stay ? "stays" : "away"}
      onchange={(value) => patchHands({ stay: value === "stays" }, "stay")}
      ariaLabel={t("post_editor_split_layout")}
    />
  </div>
  <ValueSlider
    label={t("post_editor_split_hand_size")}
    value={layout.hands[0]?.left.scale ?? 1}
    min={POST_SPLIT_MIN_SCALE}
    max={POST_SPLIT_MAX_SCALE}
    step={SHARE_STEP}
    format={percent}
    disabled={locked}
    onchange={(scale) => patchHands({ scale }, "scale")}
  />
  <ValueSlider
    label={t("post_editor_split_hand_spread")}
    value={handSpread}
    min={0}
    max={POST_SPLIT_MAX_SPREAD}
    step={SHARE_STEP}
    format={percent}
    disabled={locked}
    onchange={(spread) => patchHands({ spread }, "spread")}
  />
  {#if layout.stay}
    <div transition:growFade>
      <ValueSlider
        label={t("post_editor_split_hand_drop")}
        value={layout.hands[0]?.left.y ?? 0}
        min={0}
        max={POST_SPLIT_MAX_DROP}
        step={SHARE_STEP}
        format={percent}
        disabled={locked}
        onchange={(drop) => patchHands({ drop }, "drop")}
      />
    </div>
  {/if}
{/snippet}

<style>
  .panel {
    display: grid;
    gap: 0.75rem;
    min-width: 0;
    container-type: inline-size;
  }
  /* How it parts and which page shows share a line where there is room. */
  .heads {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 20rem), 1fr));
    gap: 0.5rem;
    min-width: 0;
  }
  /* As many columns as the panel has room for, so a wide, short panel shows
     every control at once. Rows that come and go together keep a line. */
  .rows {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 12rem), 1fr));
    grid-column: 1 / -1;
    align-items: end;
    gap: 0.5rem;
    min-width: 0;
  }
  /* Four columns: a move's time, button and length fill three of them, and
     what goes with the move takes the fourth. */
  @container (min-width: 49.5rem) {
    .move {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      grid-column: span 3;
    }
  }
  @container (min-width: 25rem) {
    .wide {
      grid-column: span 2;
    }
  }
  .hint {
    margin: 0;
    color: var(--theme-text-secondary, #aaa);
    font-size: var(--font-size-sm);
    line-height: 1.4;
  }
</style>
