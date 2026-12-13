<!-- The phone dock's Formation tray: summary boxes, each group its own screen
     with a back arrow (the Export tray's pattern), so no screen scrolls. -->
<script lang="ts">
  import type { Snippet } from "svelte";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { TunnelViewController } from "../../tunnel/tunnel-view-controller.svelte";
  import TunnelConfigurationSummary from "./TunnelConfigurationSummary.svelte";
  import TunnelColorSettings from "./TunnelColorSettings.svelte";
  import TunnelCastLinks from "./TunnelCastLinks.svelte";
  import SettingsDrillPanel, {
    type SettingsDrillItem,
  } from "#lib/shared/ui/components/settings-drill/SettingsDrillPanel.svelte";
  import SettingsDrillRow from "#lib/shared/ui/components/settings-drill/SettingsDrillRow.svelte";
  import type { ArtSettingChangeHandler } from "./art-settings-types";

  interface Props {
    controller: TunnelViewController;
    dense: boolean;
    /** The open screen, or null for the boxes. The dock gives an open
     *  screen the taller tray, so it reads this. */
    screen?: string | null;
    /** The preset browser or the tuner, from the Formation coordinator. */
    formation: Snippet;
    onSaveTunnel?: () => void;
    saveTunnelLabel: string;
    onArtSettingChange?: ArtSettingChangeHandler;
    onNavigate: (previous: string, value: string, source: string) => void;
  }

  let {
    controller,
    dense,
    screen = $bindable(null),
    formation,
    onSaveTunnel,
    saveTunnelLabel,
    onArtSettingChange,
    onNavigate,
  }: Props = $props();

  const colorModeLabels = $derived<Record<string, string>>({
    hands: t("viewer_ui_hand_colors"),
    spectrum: t("viewer_ui_spectrum"),
    custom: t("viewer_ui_custom_pair"),
  });
  const performerModeLabels = $derived<Record<string, string>>({
    inherit: t("viewer_ui_inherit"),
    custom: t("viewer_ui_two_colors"),
    hue: t("viewer_ui_shared_hue"),
  });
  // One mode for every performer reads as that mode; a mix lists each once.
  const performerColorsValue = $derived(
    [
      ...new Set(
        controller.colorPerformers.map(
          (p) => controller.performerColors[p.id]?.mode ?? "inherit"
        )
      ),
    ]
      .map((mode) => performerModeLabels[mode] ?? mode)
      .join(" · ")
  );
  const formationValue = $derived(
    `${controller.presetRecipe?.name ?? t("viewer_ui_custom")} · ${t(
      "viewer_ui_prop_count",
      { count: controller.propCount }
    )}`
  );
  const items = $derived.by((): SettingsDrillItem[] => [
    {
      id: "colors",
      label: t("viewer_detail_tunnel_colors"),
      value: colorModeLabels[controller.colorMode] ?? controller.colorMode,
    },
    ...(controller.colorPerformers.length > 0
      ? [
          {
            id: "performer-colors",
            label: t("viewer_detail_performer_colors"),
            value: performerColorsValue,
          },
        ]
      : []),
    { id: "formation", label: t("viewer_ui_formation"), value: formationValue },
    ...(controller.castLinks.length > 0
      ? [
          {
            id: "cast",
            label: t("viewer_ui_performers"),
            value: `${controller.castLinks.length}`,
          },
        ]
      : []),
  ]);

  // A screen that stops existing (the cast leaves) drops back to the boxes.
  $effect(() => {
    if (screen && !items.some((item) => item.id === screen)) {
      screen = null;
    }
  });

  // The drill's layers stack absolutely, so its host needs a height. It takes
  // the open screen's own height (its back header plus its content), up to
  // the dock's cap: a short screen leaves the stage its room instead of
  // holding the whole tray open.
  let host = $state<HTMLElement>();
  let fit = $state<number | null>(null);
  $effect(() => {
    const el = host;
    if (!el) return;
    const resize = new ResizeObserver(() => measure());
    const watch = new MutationObserver(() => observe());
    function parts(): HTMLElement[] {
      const layer = el!.querySelector<HTMLElement>(".layer");
      if (!layer) return [];
      const header = layer.querySelector<HTMLElement>(":scope > .layer-header");
      const content = layer.querySelector<HTMLElement>(
        ":scope > .layer-body > *"
      );
      return [header, content].filter((part): part is HTMLElement => !!part);
    }
    function measure(): void {
      const found = parts();
      if (found.length === 0) return;
      fit = Math.ceil(
        found.reduce((sum, part) => sum + part.getBoundingClientRect().height, 0)
      );
    }
    function observe(): void {
      resize.disconnect();
      for (const part of parts()) resize.observe(part);
      measure();
    }
    watch.observe(el, { childList: true, subtree: true });
    observe();
    return () => {
      resize.disconnect();
      watch.disconnect();
    };
  });

  function open(id: string | null, source: string): void {
    const previous = screen;
    if (previous === id) return;
    screen = id;
    onNavigate(previous ?? "boxes", id ?? "boxes", source);
  }
</script>

{#snippet boxes()}
  <div class="drill-root">
    <div class="drill-boxes">
      {#each items as item (item.id)}
        <SettingsDrillRow
          label={item.label}
          value={item.value}
          valueLines={2}
          onclick={() => open(item.id, "box")}
        />
      {/each}
      {#if onSaveTunnel}
        <button
          data-save-shortcut
          class="save-box"
          class:wide={items.length % 2 === 0}
          type="button"
          onclick={() => onSaveTunnel?.()}
        >
          <i class="fas fa-bookmark" aria-hidden="true"></i>
          <span>{saveTunnelLabel}</span>
        </button>
      {/if}
    </div>
  </div>
{/snippet}

{#snippet screenBody(id: string)}
  <div class="drill-screen">
    {#if id === "colors"}
      <TunnelColorSettings
        {controller}
        {dense}
        part="tunnel"
        {onArtSettingChange}
      />
    {:else if id === "performer-colors"}
      <TunnelColorSettings
        {controller}
        {dense}
        part="performers"
        {onArtSettingChange}
      />
    {:else if id === "cast"}
      <TunnelCastLinks links={controller.castLinks} showLabel={false} />
    {:else}
      <TunnelConfigurationSummary {controller} {dense} />
      {@render formation()}
    {/if}
  </div>
{/snippet}

<div
  class="formation-drill"
  bind:this={host}
  style:--drill-fit={fit === null ? undefined : `${fit}px`}
>
  <SettingsDrillPanel
    compact
    {items}
    selected={screen}
    onSelect={(id) => open(id, id === null ? "back_button" : "box")}
    detail={screenBody}
    listContent={boxes}
  />
</div>

<style>
  /* The dock's cap less the tray's handle, border and bottom padding (the
     Export tray's sum), or the open screen's own height when that is less.
     The taller cap for an open screen comes from the dock. A sideways
     phone's tray is wide and short, so the container query below puts every
     box in one row. */
  .formation-drill {
    display: flex;
    flex-direction: column;
    min-height: 0;
    height: min(
      calc(var(--dock-tray-max, 250px) - 29px),
      var(--drill-fit, 100vh)
    );
    container-type: inline-size;
    --drill-row-padding: 0.3125rem 0.75rem;
    --drill-row-min-height: var(--alt-touch-target, 36px);
  }
  .drill-root {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 2px;
  }
  .drill-boxes {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 6px;
  }
  /* A long word ("Benutzerdefiniert") breaks at a syllable with a hyphen,
     not at whatever letter meets the box edge. */
  .drill-boxes :global(.row-value) {
    overflow-wrap: break-word;
    hyphens: auto;
  }
  .drill-screen {
    display: flex;
    flex-direction: column;
    gap: 8px;
    container-type: inline-size;
  }
  /* Save sits with the boxes, in the cell they leave; on its own row when
     they fill theirs. Same look as the save button it replaces. */
  .save-box {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 8px;
    min-width: 0;
    min-height: var(--min-touch-target, 44px);
    padding: 6px 10px;
    border: 1.5px solid color-mix(in srgb, var(--theme-accent) 40%, transparent);
    border-radius: 10px;
    background: color-mix(in srgb, var(--theme-accent) 8%, transparent);
    color: var(--theme-accent);
    font-size: var(--font-size-sm, 0.875rem);
    font-weight: 500;
    text-align: center;
    cursor: pointer;
    transition:
      background var(--duration-instant) var(--ease-standard),
      border-color var(--duration-instant) var(--ease-standard);
  }
  .save-box.wide {
    grid-column: 1 / -1;
  }
  .save-box span {
    min-width: 0;
    overflow-wrap: anywhere;
  }
  .save-box:hover {
    background: color-mix(in srgb, var(--theme-accent) 14%, transparent);
    border-color: color-mix(in srgb, var(--theme-accent) 60%, transparent);
  }
  .save-box:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }
  @container (min-width: 34rem) {
    .drill-boxes {
      grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    }
    .save-box.wide {
      grid-column: auto;
    }
  }
</style>
