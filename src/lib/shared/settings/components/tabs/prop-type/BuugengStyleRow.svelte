<!--
  BuugengStyleRow.svelte

  The buugeng's blade style on its details page, beside Size and the Buugeng
  pair: Classic (the notation glyph) and the five generated cuts. A style is a
  look like the fan build or the triangle grip, so it never changes the prop
  type, the notation or a share link.

  Exactly one style is always active, so this composes SegmentedControl the way
  PropChiralityRow does. Each option draws one buugeng, lying flat and filling
  its tile, in the left hand's color: the teeth, holes and blade widths that
  tell the styles apart are lost at pair-preview size (Austen, 2026-11-07).
-->
<script lang="ts" module>
  import type { TranslationKey } from "#lib/shared/i18n/i18n-types.js";
  import type { BuugengStyle as LabelId } from "#lib/shared/pictograph/prop/domain/buugeng-appearance.js";

  /** Each option's name, for a summary that names the current one. */
  export const BUUGENG_STYLE_LABEL_KEYS: Record<LabelId, TranslationKey> = {
    classic: "settings_buugeng_style_classic",
    crescent: "settings_buugeng_style_crescent",
    perforated: "settings_buugeng_style_perforated",
    fire: "settings_buugeng_style_fire",
    filigree: "settings_buugeng_style_filigree",
  };
</script>

<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import SegmentedControl from "#lib/shared/ui/components/SegmentedControl.svelte";
  import { assetFetch } from "#lib/shared/net/asset-fetch.js";
  import { resolvePropRenderKey } from "#lib/shared/pictograph/prop/domain/prop-look.js";
  import { colorPropPreview } from "#lib/shared/pictograph/prop/domain/prop-preview-color.js";
  import { resolveViewerCustomColorPair } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";
  import { getMotionColor } from "#lib/shared/utils/svg-color-utils.js";
  import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import {
    BUUGENG_STYLE_OPTIONS,
    buugengAppearanceArtwork,
    normalizeBuugengStyle,
    type BuugengStyle,
  } from "#lib/shared/pictograph/prop/domain/buugeng-appearance.js";
  import type { ViewerCustomColorPair } from "#lib/shared/sequence-viewer/domain/viewer-custom-colors.js";

  let {
    propType,
    style,
    onChange,
    colors,
    fit = false,
    grow = false,
  }: {
    /** Buugeng or Big Buugeng; the tiles draw this size. */
    propType: PropType;
    style: BuugengStyle | null | undefined;
    onChange: (style: BuugengStyle) => void;
    colors?: ViewerCustomColorPair | null;
    /** The phone sheet's own Style screen: fill the given height with two
     *  rows of three, the tiles sized from that height, the screen's title
     *  standing in for the label. */
    fit?: boolean;
    /** A details page with room to spare: the tiles grow into the height
     *  left below them, never shorter than their usual size, so the moving
     *  props draw bigger (Austen, 2026-12-16). Keeps the label. */
    grow?: boolean;
  } = $props();

  const LABEL_KEYS = BUUGENG_STYLE_LABEL_KEYS;

  const current = $derived(normalizeBuugengStyle(style));
  const options = $derived(
    BUUGENG_STYLE_OPTIONS.map((option) => ({
      value: option.id,
      label: t(LABEL_KEYS[option.id]),
      tone: "both" as const,
    }))
  );

  const color = $derived(
    resolveViewerCustomColorPair(colors, {
      left: getMotionColor(HandSide.LEFT, "dark"),
      right: getMotionColor(HandSide.RIGHT, "dark"),
    }).left
  );

  function artPath(id: BuugengStyle): string {
    return (
      buugengAppearanceArtwork(propType, id, "pictograph") ??
      `/images/props/pictograph/${propType.toLowerCase()}.svg`
    );
  }

  let sources = $state<Record<string, string>>({});
  $effect(() => {
    const paths = BUUGENG_STYLE_OPTIONS.map((option) => artPath(option.id));
    let live = true;
    void Promise.all(
      paths.map(async (path) => {
        const response = await assetFetch(path);
        if (!response.ok) throw new Error(`Buugeng style art: ${response.status}`);
        return [path, await response.text()] as const;
      })
    )
      .then((entries) => {
        if (live) sources = Object.fromEntries(entries);
      })
      .catch((error) => console.warn("Could not load buugeng style art", error));
    return () => {
      live = false;
    };
  });

  function tileSrc(id: BuugengStyle): string | null {
    const source = sources[artPath(id)];
    return source
      ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(colorPropPreview(source, propType, color))}`
      : null;
  }

  let width = $state(0);
  // Two rows of three, short enough that the details page never scrolls on
  // the Fold; the phone's narrow, tall sheet takes three rows of two so each
  // blade still draws about 130px wide.
  const columns = $derived(fit ? 3 : width > 0 && width < 380 ? 2 : 3);

  function choose(next: BuugengStyle) {
    if (next !== current) onChange(next);
  }
</script>

<div
  class="style-row"
  class:fit
  class:grow
  bind:clientWidth={width}
  data-testid="buugeng-style-row"
>
  <span class="style-label">{t("settings_buugeng_style")}</span>
  <SegmentedControl
    {options}
    value={current}
    onchange={choose}
    color="accent"
    {columns}
    semantics="radiogroup"
    ariaLabel={t("settings_buugeng_style")}
  >
    {#snippet optionContent(id)}
      <span
        class="style-tile"
        data-testid={`buugeng-style-${id}`}
        data-live-prop={resolvePropRenderKey(propType, {
          buugengStyle: id as LabelId,
        })}
        data-live-frame="buugeng-style"
      >
        <span class="style-art" aria-hidden="true" data-live-art>
          {#if tileSrc(id)}
            <img src={tileSrc(id)} alt="" draggable="false" />
          {/if}
        </span>
        <span class="style-name">{t(LABEL_KEYS[id])}</span>
      </span>
    {/snippet}
  </SegmentedControl>
</div>

<style>
  .style-row {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
    margin: 0 12px 12px;
  }

  .style-label {
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
    color: var(--theme-text);
  }

  .style-row :global(.segment-label) {
    display: block;
    width: 100%;
    min-width: 0;
  }

  .style-tile {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 2px;
    width: 100%;
    padding: 2px 0;
  }

  .style-art {
    display: grid;
    place-items: center;
    width: 100%;
    max-width: 240px;
    /* The plain buugeng frame (262.6 by 135.9), so tiles keep their height
       while the art loads. */
    aspect-ratio: 262.6 / 135.9;
    padding: 2px 8px;
    box-sizing: border-box;
    pointer-events: none;
  }

  .style-art img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: contain;
  }

  .style-name {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--font-size-compact, 12px);
    font-weight: 700;
    line-height: 1.2;
  }

  /* Fit: the tiles share the screen's height instead of keeping the blade's
     proportions, so all five show whole in the phone sheet's fixed height. */
  .style-row.fit {
    flex: 1 1 0;
    height: 100%;
    min-height: 0;
    margin: 0;
    gap: 0;
  }

  .style-row.fit .style-label {
    display: none;
  }

  .style-row.fit :global(.ui-segments) {
    flex: 1 1 0;
    min-height: 0;
    grid-auto-rows: minmax(0, 1fr);
  }

  .style-row.fit :global(.ui-segments > button) {
    min-height: 0;
    align-items: stretch;
    padding: 4px;
  }

  .style-row.fit :global(.segment-label) {
    height: 100%;
  }

  .style-row.fit .style-tile {
    height: 100%;
    min-height: 0;
    gap: 4px;
    padding: 0;
  }

  .style-row.fit .style-art {
    flex: 1 1 0;
    min-height: 0;
    max-width: none;
    aspect-ratio: auto;
    padding: 2px 4px;
  }

  .style-row.fit .style-name {
    flex: 0 0 auto;
    font-size: var(--font-size-min, 14px);
  }

  /* Grow: the row takes the page's spare height and its tiles share it.
     Each picture keeps at least its usual size. */
  .style-row.grow {
    flex: 1 1 auto;
    min-height: min-content;
  }

  .style-row.grow :global(.ui-segments) {
    flex: 1 1 auto;
    grid-auto-rows: minmax(min-content, 1fr);
  }

  .style-row.grow :global(.ui-segments > button) {
    align-items: stretch;
  }

  .style-row.grow :global(.segment-label) {
    height: 100%;
  }

  .style-row.grow .style-tile {
    height: 100%;
  }

  .style-row.grow .style-art {
    flex: 1 1 auto;
    max-width: none;
    aspect-ratio: auto;
    min-height: 72px;
  }
</style>
