<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import type { HandSide } from "@tka/tka-types";
  import LabeledColorPairPicker from "#lib/shared/ui/components/LabeledColorPairPicker.svelte";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import ScrubbableNumber from "#lib/shared/ui/components/ScrubbableNumber.svelte";
  import {
    normalizePerformerColors,
    resolvePerformerColorPair,
    type TunnelPerformerColors,
  } from "../../tunnel/tunnel-prop-colors";
  import type { TunnelViewController } from "../../tunnel/tunnel-view-controller.svelte";
  import { changeArtSetting, reportArtSetting } from "./art-setting-change";
  import type {
    ArtSettingChangeHandler,
    ArtSettingValue,
  } from "./art-settings-types";

  interface Props {
    controller: TunnelViewController;
    dense: boolean;
    /** Which group to draw. The phone dock gives each group its own screen,
     *  whose back header names it, so a single group drops its own label. */
    part?: "all" | "tunnel" | "performers";
    onArtSettingChange?: ArtSettingChangeHandler;
  }

  let {
    controller,
    dense,
    part = "all",
    onArtSettingChange,
  }: Props = $props();
  let selectedId = $state<string | null>(null);
  const selected = $derived(
    controller.colorPerformers.find((p) => p.id === selectedId) ??
      controller.colorPerformers[0]
  );
  const override = $derived(
    selected ? controller.performerColors[selected.id] : undefined
  );
  const editingColors = $derived(
    override ??
      normalizePerformerColors({ custom: controller.customPropColors })
  );
  const preview = $derived(resolvePerformerColorPair(editingColors));
  const performerOptions = $derived(
    controller.colorPerformers.map((p, index) => ({
      value: p.id,
      label: `${index + 1}`,
      ariaLabel: p.label,
    }))
  );
  const performerModes = $derived([
    { value: "inherit", label: t("viewer_ui_inherit") },
    { value: "custom", label: t("viewer_ui_two_colors") },
    { value: "hue", label: t("viewer_ui_shared_hue") },
  ]);
  function updatePerformer(value: TunnelPerformerColors | null): void {
    if (!selected) return;
    changeSetting(
      `performer_colors:${selected.id}`,
      JSON.stringify(override ?? null),
      JSON.stringify(value),
      () => controller.setPerformerColors(selected.id, value)
    );
  }

  function reportSetting(
    setting: string,
    previousValue: ArtSettingValue,
    value: ArtSettingValue,
    coalesce = false
  ): void {
    reportArtSetting(
      onArtSettingChange,
      "art_tunnel",
      setting,
      previousValue,
      value,
      coalesce
    );
  }

  function changeSetting(
    setting: string,
    previousValue: ArtSettingValue,
    value: ArtSettingValue,
    mutate: () => void
  ): void {
    changeArtSetting(
      onArtSettingChange,
      "art_tunnel",
      setting,
      previousValue,
      value,
      mutate
    );
  }

  // Hand colors match the choreography cards. Spectrum remains an explicit
  // instance-coloring appearance for saved tunnels that already authored it.
  const colorOptions = $derived([
    { value: "hands", label: t("viewer_ui_hand_colors") },
    { value: "spectrum", label: t("viewer_ui_spectrum") },
    { value: "custom", label: t("viewer_ui_custom_pair") },
  ]);
</script>

<div class="tunnel-colors" class:single={part !== "all"}>
  {#if part !== "performers"}
  {#if part === "all"}
    <span class="section-label">{t("viewer_detail_tunnel_colors")}</span>
  {/if}
  <SegmentedControl
    options={colorOptions}
    value={controller.colorMode}
    onchange={(value) =>
      changeSetting("colors", controller.colorMode, value, () => {
        controller.colorMode = value as "hands" | "spectrum" | "custom";
      })}
    color="accent"
    size="sm"
  />
  <Crossfade key={controller.colorMode} animateHeight>
    {#if controller.colorMode === "custom"}
      <LabeledColorPairPicker
        left={controller.customPropColors.left}
        right={controller.customPropColors.right}
        showPairPreview={!dense}
        compact={dense}
        onchange={(hand: HandSide, value: string) => {
          const previous = controller.customPropColors[hand];
          controller.setCustomPropColor(hand, value);
          reportSetting(
            hand === "left" ? "left_prop_color" : "right_prop_color",
            previous,
            value,
            true
          );
        }}
        onswap={() => {
          const { left, right } = controller.customPropColors;
          controller.setCustomPropColor("left", right);
          controller.setCustomPropColor("right", left);
          reportSetting("left_prop_color", left, right, true);
          reportSetting("right_prop_color", right, left, true);
        }}
      />
    {:else if !dense}
      <p class="section-hint">
        {controller.colorMode === "spectrum"
          ? t("viewer_ui_generated_copies_use_distinct_hues")
          : t("viewer_ui_stage_props_match_hand_colors")}
      </p>
    {/if}
  </Crossfade>
  {/if}
  {#if selected && part !== "tunnel"}
    {#if part === "all"}
      <span class="section-label">{t("viewer_detail_performer_colors")}</span>
    {/if}
    <!-- On its own screen the performer's name sits beside the numbered
         buttons instead of under them, which keeps Shared hue in the tray. -->
    <div
      class="performer-pick"
      class:beside={part === "performers"}
      style:--performer-count={performerOptions.length}
    >
      <SegmentedControl
        options={performerOptions}
        value={selected.id}
        onchange={(id) => (selectedId = id)}
        columns={4}
        ariaLabel={t("viewer_ui_performer_to_color")}
        size="sm"
      />
      <span class="performer-label">{selected.label}</span>
    </div>
    <SegmentedControl
      options={performerModes}
      value={override?.mode ?? "inherit"}
      onchange={(mode) =>
        updatePerformer(
          mode === "inherit"
            ? null
            : {
                ...editingColors,
                mode: mode as "custom" | "hue",
                custom: preview,
              }
        )}
      ariaLabel={t("viewer_ui_performer_color_mode")}
      size="sm"
    />
    <Crossfade
      key={`${selected.id}:${override?.mode ?? "inherit"}`}
      animateHeight
    >
      {#if override?.mode === "custom"}
        <LabeledColorPairPicker
          left={preview.left}
          right={preview.right}
          showPairPreview={!dense}
          compact={dense}
          groupLabel={`${selected.label} prop colors`}
          onchange={(hand, value) =>
            updatePerformer({
              ...editingColors,
              custom: { ...editingColors.custom, [hand]: value },
            })}
          onswap={() =>
            updatePerformer({
              ...editingColors,
              custom: {
                ...editingColors.custom,
                left: preview.right,
                right: preview.left,
              },
            })}
        />
      {:else if override?.mode === "hue"}
        <div class="hue-controls" class:pairs={dense}>
          <ScrubbableNumber
            label={t("viewer_ui_shared_hue")}
            value={editingColors.hue}
            min={0}
            max={359}
            step={1}
            unit="°"
            onchange={(hue) => updatePerformer({ ...editingColors, hue })}
          />
          <ScrubbableNumber
            label={t("viewer_ui_saturation")}
            value={editingColors.saturation}
            min={0}
            max={100}
            step={1}
            unit="%"
            onchange={(saturation) =>
              updatePerformer({ ...editingColors, saturation })}
          />
          <ScrubbableNumber
            label={t("viewer_ui_left_lightness")}
            value={editingColors.leftLightness}
            min={0}
            max={100}
            step={1}
            unit="%"
            onchange={(leftLightness) =>
              updatePerformer({ ...editingColors, leftLightness })}
          />
          <ScrubbableNumber
            label={t("viewer_ui_right_lightness")}
            value={editingColors.rightLightness}
            min={0}
            max={100}
            step={1}
            unit="%"
            onchange={(rightLightness) =>
              updatePerformer({ ...editingColors, rightLightness })}
          />
          {#if !dense}
          <div class="shade-preview">
            <span
              ><i style:background={preview.left}></i>{t("viewer_detail_left")} {preview.left.toUpperCase()}</span
            >
            <span
              ><i style:background={preview.right}></i>{t("viewer_detail_right")} {preview.right.toUpperCase()}</span
            >
          </div>
          {/if}
        </div>
      {:else if part === "all"}
        <!-- On its own screen the tunnel colors are no longer "above". -->
        <p class="section-hint">{t("viewer_detail_uses_the_tunnel_colors_above")}</p>
      {/if}
    </Crossfade>
  {/if}
</div>

<style>
  .performer-label {
    font-size: var(--font-size-compact, 12px);
    font-weight: 600;
  }
  .performer-pick {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .performer-pick.beside {
    flex-direction: row-reverse;
    align-items: center;
    gap: 10px;
  }
  .performer-pick.beside .performer-label {
    flex: 1 1 0;
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .performer-pick.beside :global(.segmented-control) {
    flex: 0 1 calc(min(var(--performer-count), 4) * 3.25rem);
    min-width: 0;
  }
  .hue-controls {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  /* On a phone the four numbers sit two to a row, each name beside its
     number and free to wrap, so Shared hue fits the tray. The stage above
     already shows the pair, so the gradient bars and the hex line are left
     out there; with Arabic and German names wrapping, the hex line was what
     pushed the screen past a 360x591 phone's tray. */
  .hue-controls.pairs {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px 10px;
  }
  .hue-controls.pairs .shade-preview {
    grid-column: 1 / -1;
  }
  .hue-controls.pairs :global(.scrubbable-number) {
    justify-content: space-between;
  }
  .hue-controls.pairs :global(.scrub-label) {
    min-width: 0;
    white-space: normal;
    line-height: 1.15;
  }
  /* A sideways phone's screen is wide and short (its drill screen is the
     container): the performer buttons and the mode share one row, and the
     four numbers go four across. */
  @container (min-width: 34rem) {
    /* The performer pick takes only its own width, so the mode buttons
       get the rest and a long name ("Gemeinsamer Farbton") stays on one
       line: on a sideways phone that line was the overflow. */
    .tunnel-colors.single {
      display: grid;
      grid-template-columns: auto minmax(0, 1fr);
      align-items: center;
      gap: 4px 12px;
    }
    .tunnel-colors.single > :global(*) {
      grid-column: 1 / -1;
    }
    .tunnel-colors.single > .performer-pick {
      grid-column: 1;
    }
    .tunnel-colors.single > .performer-pick + :global(*) {
      grid-column: 2;
    }
    .hue-controls.pairs {
      grid-template-columns: repeat(4, minmax(0, 1fr));
    }
  }
  .shade-preview {
    display: flex;
    flex-wrap: wrap;
    gap: 8px 16px;
    font-size: var(--font-size-compact, 12px);
  }
  .shade-preview span {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .shade-preview i {
    width: 16px;
    height: 16px;
    border-radius: 50%;
    border: 1px solid var(--theme-stroke);
  }
  .tunnel-colors {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 16px;
    border-top: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.06));
  }

  .section-label {
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.55));
  }

  .section-hint {
    margin: 0;
    padding: 0 8px;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.6));
    font-size: var(--font-size-compact, 12px);
    line-height: 1.4;
    text-align: center;
  }

  :global(.dock-dense) .tunnel-colors {
    padding-top: 8px;
  }
  /* A group on its own drill screen sits under the screen's back header,
     which already draws the dividing line. */
  .tunnel-colors.single,
  :global(.dock-dense) .tunnel-colors.single {
    padding-top: 0;
    border-top: none;
  }
</style>
