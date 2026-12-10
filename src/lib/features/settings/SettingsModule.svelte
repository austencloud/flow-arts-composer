<!--
  SettingsModule.svelte - Settings as a proper module

  Uses standard bottom navigation (tabs provided via SETTINGS_TABS)
  Content renders based on navigationState.activeTab

  Tabs: Profile, Props, Background, Misc
  Accessed via gear icon in sidebar footer (not in main module list)

  Mobile: Swipe left from left edge to exit (matches portal animation direction)
-->
<script lang="ts">
  import { actionIconClass } from "#lib/shared/ui/icons/action-icons.js";
  import { getDeviceDetector } from "#lib/shared/device/get-device-detector.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { onMount } from "svelte";
  import {
    getSettings,
    updateSetting,
  } from "#lib/shared/application/state/app-state.svelte.js";
  import { areServicesInitialized } from "#lib/shared/application/state/services.svelte.js";
  import IOSSkeletonLoader from "#lib/shared/settings/components/IOSSkeletonLoader.svelte";
  import Toast from "#lib/shared/settings/components/Toast.svelte";
  import {
    handleModuleChange,
    handleSectionChange,
  } from "#lib/shared/navigation-coordinator/navigation-coordinator.svelte.js";
  import type { ModuleId } from "#lib/shared/navigation/domain/types.js";
  import type { DeviceDetector } from "#lib/shared/device/services/device-detector.js";
  import type { ResponsiveSettings } from "#lib/shared/device/domain/models/device-models.js";
  import type { HapticFeedback } from "#lib/shared/application/services/haptic-feedback.js";
  import { applyThemeForBackground } from "#lib/shared/settings/utils/background-theme-calculator.js";
  import type { AppSettings } from "#lib/shared/settings/domain/app-settings.js";

  // Navigation state - use global activeTab
  import { navigationState } from "#lib/shared/navigation/state/navigation-state.svelte.js";
  import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
  import { isTabAccessible } from "#lib/shared/auth/domain/guest-access-config.js";

  // Import all tab components directly
  import ProfileTab from "#lib/shared/settings/components/tabs/ProfileTab.svelte";
  import ReleaseNotesTab from "#lib/shared/settings/components/tabs/ReleaseNotesTab.svelte";
  import PropTypeTab from "#lib/shared/settings/components/tabs/PropTypeTab.svelte";
  import DisplayTab from "#lib/shared/settings/components/tabs/DisplayTab.svelte";
  import PreferencesTab from "#lib/shared/settings/components/tabs/PreferencesTab.svelte";
  import LanguagePreference from "#lib/shared/settings/components/tabs/preferences/LanguagePreference.svelte";
  import ShortcutCenter from "#lib/shared/keyboard/components/ShortcutCenter.svelte";
  import NotificationPreferencesPanel from "#lib/features/feedback/components/NotificationPreferencesPanel.svelte";

  // Reactive settings - derives from getSettings() to maintain reactivity
  let settings = $derived(getSettings());

  // Toast notification state
  let showToast = $state(false);
  let toastMessage = $state(t("settings_saved"));

  // Device detection for layout awareness
  let deviceDetector: DeviceDetector | null = null;
  let responsiveSettings = $state<ResponsiveSettings | null>(null);

  // Haptic feedback service
  let hapticService: HapticFeedback | null = null;

  // Back header is no longer needed on mobile/tablet since back button is now in bottom nav
  // Desktop has sidebar with its own back button
  // Keep this false - back functionality is handled by navigation
  let showBackHeader = $derived(false);

  onMount(() => {
    let deviceCleanup: (() => void) | undefined;
    try {
      deviceDetector = getDeviceDetector();
      if (deviceDetector) {
        responsiveSettings = deviceDetector.getResponsiveSettings();
        deviceCleanup = deviceDetector.onCapabilitiesChanged(() => {
          responsiveSettings = deviceDetector!.getResponsiveSettings();
        });
      }
      hapticService = getHapticFeedback();
    } catch (error) {
      console.warn("SettingsModule: Failed to resolve DeviceDetector", error);
    }

    return () => {
      deviceCleanup?.();
    };
  });

  // Ensure theme is applied whenever background changes
  $effect(() => {
    const bgType = settings?.backgroundType;
    if (bgType) {
      applyThemeForBackground(bgType);
    }
  });

  // Check if settings are loaded AND services are initialized
  const isSettingsLoaded = $derived(
    settings &&
      typeof settings === "object" &&
      Object.keys(settings).length > 0 &&
      areServicesInitialized()
  );

  // Adapter for settings updates with instant save
  // Uses updateSetting (singular) to avoid race conditions when multiple
  // updates happen in quick succession (e.g., resetToDefaults calls 7+ updates)
  function handleSettingUpdate(event: { key: string; value: unknown }) {
    try {
      // Use updateSetting to directly update the specific key
      // This avoids race conditions from spreading stale settings objects
      updateSetting(
        event.key as keyof AppSettings,
        event.value as AppSettings[keyof AppSettings]
      );

      flashToast(t("settings_save_success"), 1500);
    } catch (error) {
      console.error("Settings save failed:", error);
      // Keep error toast visible longer
      flashToast(t("settings_save_failed"), 3000);
    }
  }

  // One timer for the whole burst: a preset writes six keys at once, and a
  // timer per write let an early one hide the toast while later saves ran.
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  function flashToast(message: string, duration: number) {
    toastMessage = message;
    showToast = true;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      showToast = false;
    }, duration);
  }

  // Use navigation state's active tab
  const activeTab = $derived(
    authState.isFullAccount ||
      isTabAccessible("settings", navigationState.activeTab, "guest")
      ? navigationState.activeTab
      : "preferences"
  );

  // Swipe-to-exit gesture state
  let swipeStartX = 0;
  let swipeStartY = 0;
  let isSwiping = $state(false);
  let swipeProgress = $state(0); // 0 to 1, for visual feedback
  const SWIPE_EDGE_ZONE = 50; // px from left edge to start swipe
  const SWIPE_THRESHOLD = 100; // px to trigger exit
  const SWIPE_ANGLE_THRESHOLD = 30; // degrees - must be mostly horizontal

  function handleTouchStart(e: TouchEvent) {
    const touch = e.touches[0];
    if (!touch) return;

    // Only track swipes starting from left edge
    if (touch.clientX <= SWIPE_EDGE_ZONE) {
      swipeStartX = touch.clientX;
      swipeStartY = touch.clientY;
      isSwiping = true;
      swipeProgress = 0;
    }
  }

  function handleTouchMove(e: TouchEvent) {
    if (!isSwiping) return;

    const touch = e.touches[0];
    if (!touch) return;

    const deltaX = touch.clientX - swipeStartX;
    const deltaY = touch.clientY - swipeStartY;

    // Check angle - must be mostly horizontal (swipe right to exit)
    const angle = Math.abs(Math.atan2(deltaY, deltaX) * (180 / Math.PI));
    if (angle > SWIPE_ANGLE_THRESHOLD && angle < 180 - SWIPE_ANGLE_THRESHOLD) {
      // Too vertical, cancel swipe
      isSwiping = false;
      swipeProgress = 0;
      return;
    }

    // Only track rightward swipes (positive deltaX)
    if (deltaX > 0) {
      swipeProgress = Math.min(deltaX / SWIPE_THRESHOLD, 1);
    }
  }

  async function handleTouchEnd() {
    if (!isSwiping) return;

    if (swipeProgress >= 1) {
      // Swipe completed - exit settings
      const previousModule = navigationState.previousModule || "create";
      await handleModuleChange(previousModule as ModuleId);
    }

    // Reset state
    isSwiping = false;
    swipeProgress = 0;
  }

  function handleTouchCancel() {
    isSwiping = false;
    swipeProgress = 0;
  }

  // Handle back button tap - return to previous module
  async function handleBackToModule() {
    hapticService?.trigger("selection");
    const previousModuleId = navigationState.previousModule || "create";
    await handleModuleChange(previousModuleId as ModuleId);
  }
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<!-- Swipe zone wrapper for edge-swipe to exit -->
<div
  class="settings-module settings-swipe-zone"
  ontouchstart={handleTouchStart}
  ontouchmove={handleTouchMove}
  ontouchend={handleTouchEnd}
  ontouchcancel={handleTouchCancel}
>
  <!-- Back header - shown on mobile/tablet only (desktop has sidebar with back button) -->
  {#if showBackHeader}
    <header class="back-header">
      <button
        type="button"
        class="back-header-button"
        onclick={handleBackToModule}
        aria-label={t("action_go_back")}
      >
        <i class={actionIconClass("back")} aria-hidden="true"></i>
      </button>
      <span class="back-header-title">{t("module_settings")}</span>
    </header>
  {/if}

  <!-- Swipe indicator on left edge -->
  <div
    class="swipe-indicator"
    class:active={isSwiping}
    style="--swipe-progress: {swipeProgress}"
  >
    <div class="swipe-arrow">
      <i class="fas fa-chevron-right" aria-hidden="true"></i>
    </div>
  </div>

  {#if !isSettingsLoaded}
    <div class="loading-state">
      {#if activeTab === "preferences"}
        <LanguagePreference />
      {/if}
      <IOSSkeletonLoader variant="toggle" count={8} />
    </div>
  {:else}
    <div class="settings-module-body">
      <section class="panel">
        {#if activeTab === "profile"}
          <ProfileTab
            currentSettings={settings}
            onSettingUpdate={handleSettingUpdate}
          />
        {:else if activeTab === "release-notes"}
          <ReleaseNotesTab
            backLabel={t("settings_preferences")}
            onBack={() => handleSectionChange("preferences")}
          />
        {:else if activeTab === "display"}
          <!-- Theme lives here since 2026-11-02 (the Theme tab folded in). -->
          <DisplayTab {settings} onUpdate={handleSettingUpdate} />
        {:else if activeTab === "props"}
          <PropTypeTab {settings} onUpdate={handleSettingUpdate} />
        {:else if activeTab === "notifications"}
          <NotificationPreferencesPanel />
        {:else if activeTab === "preferences"}
          <PreferencesTab
            currentSettings={settings}
            onSettingUpdate={handleSettingUpdate}
          />
        {:else if activeTab === "keyboard"}
          <ShortcutCenter
            backLabel={t("settings_preferences")}
            onBack={() => handleSectionChange("preferences")}
          />
        {:else}
          <!-- Fallback to account if unknown tab -->
          <ProfileTab
            currentSettings={settings}
            onSettingUpdate={handleSettingUpdate}
          />
        {/if}
      </section>
    </div>
  {/if}

  <!-- Toast Notification -->
  <Toast show={showToast} message={toastMessage} />
</div>

<style>
  .settings-module {
    position: relative;
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
    background: transparent;
    color: var(--foreground, #ffffff);
    font-family:
      -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
  }

  /* Arrows point the way the page reads. In Arabic the back button sits on
     the right and a box opens toward the left, so every back arrow and
     drill-in chevron in Settings is mirrored, as Fuse's rule chevron is. The
     swipe hint stays: it shows a finger moving from the screen's left edge,
     which is physical, not reading order. Icons from the action icon map
     (icon-mirror-rtl) are already turned by the shared rule in app.css, so
     they are left out here; turning them twice would point them back. */
  .settings-module:dir(rtl)
    :global(
      :is(
          .fa-chevron-left,
          .fa-chevron-right,
          .fa-arrow-left,
          .fa-arrow-right
        ):not(.swipe-arrow > i, .icon-mirror-rtl)
    ) {
    transform: scaleX(-1);
  }

  /* Remove tap highlight across all settings buttons */
  :global(.settings-module button) {
    -webkit-tap-highlight-color: transparent;
  }

  .back-header {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 12px;
    padding: 12px 16px;
    /* Dark glass panel */
    background: rgba(0, 0, 0, 0.5);
    backdrop-filter: blur(24px);
    -webkit-backdrop-filter: blur(24px);
    border-bottom: 1px solid var(--theme-stroke);
  }

  .back-header-button {
    display: flex;
    align-items: center;
    justify-content: center;
    width: var(--min-touch-target);
    height: var(--min-touch-target);
    min-width: var(--min-touch-target);
    min-height: var(--min-touch-target);
    padding: 0;
    /* Subtle glass button */
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.06));
    border: 1px solid var(--theme-stroke);
    border-radius: 12px;
    color: var(--theme-text-dim, var(--theme-text-dim));
    cursor: pointer;
    touch-action: manipulation;
    -webkit-tap-highlight-color: transparent;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard),
      opacity var(--duration-fast) var(--ease-standard),
      transform var(--duration-fast) var(--ease-standard),
      box-shadow var(--duration-fast) var(--ease-standard),
      width var(--duration-fast) var(--ease-standard),
      height var(--duration-fast) var(--ease-standard);
  }

  .back-header-button:hover {
    background: color-mix(in srgb, var(--theme-accent) 15%, transparent);
    border-color: color-mix(
      in srgb,
      var(--theme-accent, var(--theme-accent)) 30%,
      transparent
    );
    color: var(--theme-accent);
  }

  .back-header-button:active {
    transform: scale(0.95);
    background: color-mix(
      in srgb,
      var(--theme-accent, var(--theme-accent)) 20%,
      transparent
    );
  }

  .back-header-button i {
    font-size: var(--font-size-sm);
    transition: transform var(--duration-fast) var(--ease-standard);
  }

  .back-header-button:hover i {
    transform: translateX(-2px);
  }

  .back-header-title {
    font-size: var(--font-size-base);
    font-weight: 600;
    color: var(--theme-text);
  }

  .settings-module-body {
    flex: 1 1 0%;
    display: flex;
    flex-direction: column;
    align-items: stretch;
    overflow-y: auto;
    padding: clamp(8px, 2vw, 16px);
    min-height: 0;
  }

  .settings-module-body::-webkit-scrollbar {
    width: 6px;
  }

  .settings-module-body::-webkit-scrollbar-track {
    background: transparent;
  }

  .settings-module-body::-webkit-scrollbar-thumb {
    background: color-mix(in srgb, var(--theme-accent) 25%, transparent);
    border-radius: 3px;
  }

  /* Panel - content card - fills available space, allows internal scrolling */
  .panel {
    border-radius: 16px;
    /* Reduced padding to maximize grid space */
    padding: clamp(6px, 1.5vw, 12px);
    min-width: 0;
    width: 100%;
    /* Flex to fill available height, min-height: 0 allows shrinking */
    flex: 1 1 0%;
    min-height: 0;
    display: flex;
    flex-direction: column;
    align-items: stretch;
  }

  /* The shared tab view transition (navigation coordinator) animates the
     element with this name when the section changes. Named only while a tab
     slide runs, so the Settings portal still zooms the panel with the page. */
  :global(html.tab-slide-left) .panel,
  :global(html.tab-slide-right) .panel {
    view-transition-name: tab-content;
  }

  /* Every tab sits on the same dark surface, so the surface gets its own
     name: it reshapes from one tab's panel to the next while only its
     contents crossfade. Fading two dark panels out and in let the
     background flash through between them. Each tab renders at most one. */
  @media (prefers-reduced-motion: no-preference) {
    :global(html.tab-slide-left)
      .panel
      :global(
        :is(
          .account-workspace,
          .preferences-workspace,
          .notification-workspace,
          .props-workspace,
          .display-workspace
        )
      ),
    :global(html.tab-slide-right)
      .panel
      :global(
        :is(
          .account-workspace,
          .preferences-workspace,
          .notification-workspace,
          .props-workspace,
          .display-workspace
        )
      ) {
      view-transition-name: settings-surface;
    }

    /* The morphing box is the panel itself: it carries the surface fill,
       border and shadow while it reshapes, and clips both snapshots to its
       rounded corners. Tabs differ in height far more than in width, so the
       snapshots keep their own height and only the box grows or shrinks
       around them; stretching them to fit made the outgoing tab swell or
       shrink as it faded. */
    :global(html:has(.settings-module))::view-transition-group(
      settings-surface
    ) {
      overflow: clip;
      border-radius: 1.25em;
      outline: 1px solid var(--theme-stroke-strong, var(--theme-stroke));
      outline-offset: -1px;
      background: color-mix(
        in srgb,
        var(--theme-panel-bg, rgba(0, 0, 0, 0.88)) 14%,
        #070b10 86%
      );
      box-shadow: var(--theme-panel-shadow, 0 1rem 3rem rgba(0, 0, 0, 0.35));
      animation-duration: var(--duration-emphasis);
      animation-timing-function: var(--ease-out);
    }

    :global(
      html[data-theme-luminance="bright"]:has(.settings-module)
    )::view-transition-group(settings-surface) {
      background: color-mix(
        in srgb,
        var(--theme-panel-bg, rgba(255, 255, 255, 0.88)) 14%,
        #f6f7f9 86%
      );
    }
  }

  /* Settings' own take on the shared tab slide: the outgoing tab drifts away
     and fades fast, the incoming one rises from the side of the tab that was
     picked (later tabs from below, earlier from above) with a little depth,
     overlapping the exit so the panel is never empty. Scoped by :has so other
     modules keep the shared slide once this stylesheet has loaded. */
  @media (prefers-reduced-motion: no-preference) {
    :global(html.tab-slide-left:has(.settings-module))::view-transition-old(
      tab-content
    ) {
      animation: var(--duration-fast) var(--ease-in) both settings-tab-out-up;
    }

    :global(html.tab-slide-left:has(.settings-module))::view-transition-new(
      tab-content
    ) {
      animation: var(--duration-emphasis) var(--ease-out)
        calc(var(--duration-fast) / 2) both settings-tab-in-up;
    }

    :global(html.tab-slide-right:has(.settings-module))::view-transition-old(
      tab-content
    ) {
      animation: var(--duration-fast) var(--ease-in) both settings-tab-out-down;
    }

    :global(html.tab-slide-right:has(.settings-module))::view-transition-new(
      tab-content
    ) {
      animation: var(--duration-emphasis) var(--ease-out)
        calc(var(--duration-fast) / 2) both settings-tab-in-down;
    }
  }

  @keyframes -global-settings-tab-out-up {
    to {
      opacity: 0;
      transform: translateY(-1.5rem) scale(0.98);
    }
  }

  @keyframes -global-settings-tab-in-up {
    from {
      opacity: 0;
      transform: translateY(2.5rem) scale(0.98);
    }
  }

  @keyframes -global-settings-tab-out-down {
    to {
      opacity: 0;
      transform: translateY(1.5rem) scale(0.98);
    }
  }

  @keyframes -global-settings-tab-in-down {
    from {
      opacity: 0;
      transform: translateY(-2.5rem) scale(0.98);
    }
  }

  /* Loading state */
  .loading-state {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: clamp(16px, 3vw, 32px);
    width: 100%;
    max-width: 900px;
    margin: 0 auto;
  }

  .swipe-indicator {
    position: absolute;
    left: 0;
    top: 0;
    bottom: 0;
    width: var(--min-touch-target);
    display: flex;
    align-items: center;
    justify-content: center;
    pointer-events: none;
    z-index: 10;
    opacity: 0;
    transform: translateX(-100%);
    transition:
      opacity var(--duration-fast) var(--ease-standard),
      transform var(--duration-fast) var(--ease-standard);
  }

  .swipe-indicator.active {
    opacity: calc(var(--swipe-progress, 0) * 0.8 + 0.2);
    transform: translateX(calc(var(--swipe-progress, 0) * 100% - 100%));
  }

  .swipe-arrow {
    width: 36px;
    height: 36px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: color-mix(
      in srgb,
      var(--theme-accent, var(--theme-accent)) 20%,
      rgba(0, 0, 0, 0.3)
    );
    border-radius: 50%;
    border: 1px solid
      color-mix(
        in srgb,
        var(--theme-accent, var(--theme-accent)) 35%,
        transparent
      );
    box-shadow: 0 0 12px
      color-mix(
        in srgb,
        var(--theme-accent, var(--theme-accent)) 30%,
        transparent
      );
  }

  .swipe-arrow i {
    color: var(--theme-accent);
    font-size: var(--font-size-sm);
    transform: translateX(calc(var(--swipe-progress, 0) * 2px));
    transition: transform var(--duration-instant) var(--ease-standard);
  }

  /* Reduced motion */
  @media (prefers-reduced-motion: reduce) {
    *,
    *::before,
    *::after {
      transition-duration: 0s !important;
      animation-duration: 0s !important;
    }

    .swipe-indicator,
    .swipe-arrow i {
      transition: none !important;
    }
  }
</style>
