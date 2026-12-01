<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import PanelButton from "#lib/shared/components/panel/PanelButton.svelte";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import ValueSlider from "#lib/shared/ui/components/ValueSlider.svelte";
  import { growFade } from "#lib/shared/transitions/motion.js";
  import {
    POST_SPLIT_MAX_MOVE_SECONDS,
    POST_SPLIT_MIN_MOVE_SECONDS,
    type PostAnimationSplit,
    type PostSplitPerformerHands,
  } from "#lib/shared/media-composition/domain/post-animation-split.js";
  import {
    splitHandsStart,
    splitHandsTogether,
  } from "#lib/shared/media-composition/domain/post-animation-split-cast.js";

  /**
   * One performer's tab of a split by performer: whether their canvas parts
   * into their two hands, when, and when the hands go home. Their hands start
   * out on the others' times, and can be put back on them. How the hands are
   * laid out, the style and the flash are everyone's, on their own tabs.
   */
  let {
    split,
    performer,
    playhead,
    duration,
    locked,
    oncommit,
  }: {
    split: PostAnimationSplit;
    performer: number;
    /** On the clip's own clock. */
    playhead: number;
    duration: number;
    locked: boolean;
    oncommit: (next: PostAnimationSplit, field: string) => void;
  } = $props();

  const TIME_STEP = 1 / 30;
  const SHARE_STEP = 0.01;
  const SLIDER_MAX_MOVE_SECONDS = Math.min(3, POST_SPLIT_MAX_MOVE_SECONDS);

  const own = $derived(
    split.hands?.find((entry) => entry.performer === performer) ?? null
  );
  const together = $derived(splitHandsTogether(split, performer));
  const seconds = (value: number) => `${value.toFixed(2)} s`;

  function commitHands(
    next: PostSplitPerformerHands | null,
    field: string
  ): void {
    const { hands = [], ...rest } = split;
    const others = hands.filter((entry) => entry.performer !== performer);
    const all = next ? [...others, next] : others;
    oncommit(
      all.length > 0 ? { ...rest, hands: all } : rest,
      `${field}:${performer}`
    );
  }
  function patch(change: Partial<PostSplitPerformerHands>, field: string) {
    if (own) commitHands({ ...own, ...change }, field);
  }
  function withoutClose(
    current: PostSplitPerformerHands
  ): PostSplitPerformerHands {
    const { closeAt: _at, closeSeconds: _seconds, ...rest } = current;
    return rest;
  }
</script>

<SegmentedControl
  color="accent"
  density="compact"
  options={[
    { value: "whole", label: t("post_editor_split_off"), disabled: locked },
    {
      value: "hands",
      label: t("post_editor_split_by_hand"),
      disabled: locked,
    },
  ]}
  value={own ? "hands" : "whole"}
  onchange={(value) =>
    commitHands(
      value === "hands"
        ? (own ?? splitHandsStart(split, performer, playhead, duration))
        : null,
      "parts"
    )}
  ariaLabel={t("post_editor_tool_split_hands")}
/>
{#if own}
  <div class="rows move" transition:growFade>
    <ValueSlider
      label={t("post_editor_split_opens_at")}
      value={Math.max(split.openAt, own.openAt)}
      min={Math.max(0, split.openAt)}
      max={duration}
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
      value={own.openSeconds}
      min={POST_SPLIT_MIN_MOVE_SECONDS}
      max={SLIDER_MAX_MOVE_SECONDS}
      step={SHARE_STEP}
      format={seconds}
      disabled={locked}
      onchange={(openSeconds) => patch({ openSeconds }, "openSeconds")}
    />
  </div>
  <div transition:growFade>
    <PanelButton
      disabled={locked}
      fullWidth
      onclick={() =>
        own.closeAt === undefined
          ? patch({ closeAt: Math.max(own.openAt, playhead) }, "closeAt")
          : commitHands(withoutClose(own), "closeAt")}
    >
      {own.closeAt === undefined
        ? t("post_editor_split_close_here")
        : split.closeAt === undefined
          ? t("post_editor_split_stays_apart")
          : t("post_editor_split_with_people")}
    </PanelButton>
  </div>
{/if}
{#if together}
  <div class="together" transition:growFade>
    <PanelButton
      disabled={locked}
      fullWidth
      onclick={() => commitHands(together, "together")}
    >
      {t("post_editor_split_same_times")}
    </PanelButton>
  </div>
{/if}
{#if own?.closeAt !== undefined}
  <div class="rows move" transition:growFade>
    <ValueSlider
      label={t("post_editor_split_closes_at")}
      value={own.closeAt}
      min={0}
      max={duration}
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
      value={own.closeSeconds ?? own.openSeconds}
      min={POST_SPLIT_MIN_MOVE_SECONDS}
      max={SLIDER_MAX_MOVE_SECONDS}
      step={SHARE_STEP}
      format={seconds}
      disabled={locked}
      onchange={(closeSeconds) => patch({ closeSeconds }, "closeSeconds")}
    />
  </div>
{/if}

<style>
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
    .together {
      order: 1;
    }
  }
</style>
