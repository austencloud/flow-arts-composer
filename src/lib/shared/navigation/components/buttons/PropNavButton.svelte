<!-- PropNavButton - Circular prop type button for bottom/side navigation -->
<!-- Tap: toggle prop drawer. Long-press (touch only): open quick feedback panel. -->
<script lang="ts">
  import { localizedPropName } from "#lib/shared/settings/components/tabs/prop-type/localized-prop-name.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { onMount } from "svelte";
  import NavButton from "./NavButton.svelte";
  import SelectedPropPreview from "./SelectedPropPreview.svelte";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import { propDrawerState } from "#lib/shared/settings/state/prop-drawer-state.svelte.js";
  import { quickFeedbackState } from "#lib/shared/feedback/state/quick-feedback-state.svelte.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";

  const LONG_PRESS_MS = 500;

  let hapticService: HapticFeedback | undefined;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let suppressClick = $state(false);

  onMount(() => {
    hapticService = getHapticFeedback();
  });

  const settings = $derived(getSettings());
  const leftPropType = $derived(settings.leftPropType ?? PropType.STAFF);
  const rightPropType = $derived(
    settings.catDogMode
      ? (settings.rightPropType ?? leftPropType)
      : leftPropType
  );
  const propLabel = $derived(
    rightPropType === leftPropType
      ? localizedPropName(leftPropType)
      : `${localizedPropName(leftPropType)} + ${localizedPropName(rightPropType)}`
  );

  function startLongPress(event: PointerEvent) {
    if (event.pointerType === "mouse") return;
    clearLongPress();
    longPressTimer = setTimeout(() => {
      suppressClick = true;
      hapticService?.trigger("selection");
      quickFeedbackState.toggle();
    }, LONG_PRESS_MS);
  }

  function clearLongPress() {
    if (longPressTimer) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
  }

  function handleClick() {
    if (suppressClick) {
      suppressClick = false;
      return;
    }
    propDrawerState.toggle();
  }
</script>

<!-- The NavButton is the one real button: tap, Enter and long-press all go
     through it, so screen readers and the keyboard find a single control. -->
<div class="prop-nav-button-wrapper">
  <div class="prop-button-container">
    <NavButton
      iconContent={propIcon}
      label={t("nav_ui_prop")}
      type="special"
      color="var(--theme-accent, #818cf8)"
      gradient="var(--theme-accent, #818cf8)"
      ariaLabel={t("nav_change_props_current", { prop: propLabel })}
      active={false}
      onClick={handleClick}
      onpointerdown={startLongPress}
      onpointerup={clearLongPress}
      onpointerleave={clearLongPress}
      onpointercancel={clearLongPress}
      oncontextmenu={(e) => e.preventDefault()}
    />
  </div>
</div>

{#snippet propIcon()}<SelectedPropPreview
    box={{ width: 32, height: 26 }}
  />{/snippet}

<style>
  .prop-nav-button-wrapper {
    display: contents;
    touch-action: manipulation;
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }

  .prop-button-container {
    position: relative;
    display: inline-flex;
    touch-action: manipulation;
    -webkit-touch-callout: none;
    -webkit-user-select: none;
    user-select: none;
  }

  /* Give the prop button an accent border so it stands out */
  .prop-button-container :global(.nav-button.special) {
    border: 1px solid var(--theme-accent, #818cf8);
  }

  @media (prefers-reduced-motion: reduce) {
    .prop-button-container :global(.nav-button.special) {
      transition: none;
    }
  }
</style>
