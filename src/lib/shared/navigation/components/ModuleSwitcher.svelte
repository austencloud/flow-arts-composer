<!--
  ModuleSwitcher - Module Navigation Drawer

  A standardized drawer component for switching between app modules.
  Uses the shared Drawer component (vaul-svelte based) for consistent UX.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { getDeviceDetector } from "#lib/shared/device/get-device-detector.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { onMount } from "svelte";
  import { desktopSidebarState } from "../../layout/desktop-sidebar-state.svelte";
  import type { ModuleDefinition, ModuleId } from "../domain/types";
  import ModuleList from "./ModuleList.svelte";
  import ModuleDestinationList from "./ModuleDestinationList.svelte";
  import type { HapticFeedback } from "../../application/services/haptic-feedback";
  import type { DeviceDetector } from "#lib/shared/device/services/device-detector.js";
  import type { ResponsiveSettings } from "../../device/domain/models/device-models";
  import Drawer from "../../foundation/ui/Drawer.svelte";
  import AccountRow from "./account/AccountRow.svelte";
  import { authDrawerState } from "../../auth/state/auth-drawer-state.svelte";
  import { authState } from "../../auth/state/auth-state.svelte";
  import { inboxState } from "../../inbox/state/inbox-state.svelte";
  import { userPreviewState } from "../../debug/state/user-preview-state.svelte";
  import { supportModalState } from "../../support/state/support-modal-state.svelte";
  import { whatsNewState } from "../../settings/state/whats-new-state.svelte";
  import ReleaseUnreadDot from "../../settings/components/ReleaseUnreadDot.svelte";
  import { installNudge } from "../../pwa/install-nudge-state.svelte";
  import { Crossfade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import { popIn, motionDuration } from "#lib/shared/transitions/motion.js";
  import { createLayoutMotion } from "#lib/shared/transitions/layout-flip.js";
  import { navigationState } from "../state/navigation-state.svelte";
  import { getAccessibleSectionsForModule } from "#lib/shared/navigation-coordinator/navigation-coordinator.svelte.js";

  let {
    // Current state
    currentModule,
    currentModuleName,

    // Available options
    modules = [],

    // Callbacks
    onModuleChange,
    onModuleHomeSelect,
  } = $props<{
    currentModule: ModuleId;
    currentModuleName: string;
    modules: ModuleDefinition[];
    onModuleChange?: (
      moduleId: ModuleId,
      targetTab?: string
    ) => void | Promise<void>;
    onModuleHomeSelect?: (moduleId: ModuleId) => void;
  }>();

  let hapticService: HapticFeedback = null!;
  let deviceDetector: DeviceDetector | null = null;
  let isOpen = $state(false);
  let selectedModuleId = $state<ModuleId | null>(null);
  let drawerContainer = $state<HTMLDivElement | null>(null);
  const headerMotion = createLayoutMotion({
    getRoot: () => drawerContainer,
    groups: [
      { selector: "[data-navigation-header]", datasetKey: "navigationHeader" },
    ],
    getDuration: () => motionDuration(DURATION.normal),
    resize: "layout",
  });

  $effect.pre(() => {
    selectedModuleId;
    if (isOpen) headerMotion.capture();
    else headerMotion.cancel();
  });

  $effect(() => {
    selectedModuleId;
    if (isOpen) headerMotion.play();
  });

  $effect(() => () => headerMotion.cancel());

  const localizedCurrentModuleName = $derived.by(() => {
    const module = modules.find(
      (item: ModuleDefinition) => item.id === currentModule
    );
    return module ? t(module.labelKey) : currentModuleName;
  });

  // The list region is the only part of the sheet that scrolls, and only when
  // the sheet reaches its height cap. Each view starts at the top.
  let listScroller = $state<HTMLElement | null>(null);

  function resetListScroll() {
    listScroller?.scrollTo({ top: 0 });
  }


  const selectedModule = $derived(
    modules.find(
      (module: ModuleDefinition) => module.id === selectedModuleId
    ) ?? null
  );
  const selectedSections = $derived(
    selectedModuleId ? getAccessibleSectionsForModule(selectedModuleId) : []
  );
  const drillDirection = $derived<-1 | 1>(selectedModuleId ? 1 : -1);


  const hasUnread = $derived(inboxState.totalUnreadCount > 0);
  const unreadCount = $derived(inboxState.totalUnreadCount);

  // A full account (member) — NOT an anonymous guest, who is technically
  // authenticated. Inbox / Sign Out / profile navigation are member-only;
  // guests get the AccountRow "Sign in" entry instead.
  const isFullAccount = $derived(authState.isFullAccount);

  // Responsive settings from DeviceDetector (same as MobileNavigation)
  let responsiveSettings = $state<ResponsiveSettings | null>(null);

  // Determine drawer placement based on navigation layout
  // - Landscape mobile (side navigation) → drawer from left
  // - Portrait mobile (bottom navigation) → drawer from bottom
  let drawerPlacement = $derived<"left" | "bottom">(
    responsiveSettings?.isLandscapeMobile ? "left" : "bottom"
  );

  // Auto-close drawer when desktop sidebar appears (e.g. viewport resized wider)
  $effect(() => {
    if (desktopSidebarState.isVisible && isOpen) {
      isOpen = false;
    }
  });

  function closeDrawer() {
    hapticService?.trigger("selection");
    isOpen = false;
  }

  function openDrawer() {
    hapticService?.trigger("selection");
    selectedModuleId = null;
    resetListScroll();
    isOpen = true;
  }

  // Sign in opens the one sign-in surface (a screen of its own on a phone)
  // over the menu, which stays where it was underneath. Signed-in people keep
  // their account row and its actions here.
  function handleSignIn() {
    hapticService?.trigger("selection");
    authDrawerState.showOnRequest("signin", undefined, undefined, {
      surface: "auth_sheet",
      origin: "module_navigation",
    });
  }

  function handleInboxClick() {
    hapticService?.trigger("selection");
    inboxState.open();
    closeDrawer();
  }

  onMount(() => {
    hapticService = getHapticFeedback();

    // Resolve DeviceDetector service (same pattern as MobileNavigation)
    let deviceCleanup: (() => void) | undefined;
    try {
      deviceDetector = getDeviceDetector();

      if (deviceDetector) {
        // Get initial responsive settings
        responsiveSettings = deviceDetector.getResponsiveSettings();

        // Subscribe to device capability changes
        deviceCleanup = deviceDetector.onCapabilitiesChanged(() => {
          responsiveSettings = deviceDetector!.getResponsiveSettings();
        });
      }
    } catch (error) {
      console.warn("ModuleSwitcher: Failed to resolve DeviceDetector", error);
    }

    // Return cleanup function
    return () => {
      deviceCleanup?.();
    };
  });

  async function handleModuleSelect(moduleId: ModuleId) {
    const module = modules.find(
      (candidate: ModuleDefinition) => candidate.id === moduleId
    );
    if (!module) return;

    // A module with a home screen opens it directly: the home is its chooser,
    // so a drill-in list would only repeat it.
    if (module.home) {
      hapticService?.trigger("selection");
      onModuleHomeSelect?.(moduleId);
      closeDrawer();
      return;
    }

    const sections = getAccessibleSectionsForModule(moduleId);
    if (sections.length > 1) {
      selectedModuleId = moduleId;
      return;
    }

    await onModuleChange?.(moduleId, sections[0]?.id);
    closeDrawer();
  }

  async function handleDestinationSelect(sectionId?: string) {
    if (!selectedModule) return;
    hapticService?.trigger("selection");
    if (sectionId) {
      await onModuleChange?.(selectedModule.id, sectionId);
    } else {
      onModuleHomeSelect?.(selectedModule.id);
    }
    closeDrawer();
  }

  function handleDrillBack() {
    hapticService?.trigger("selection");
    selectedModuleId = null;
  }

  function handleAccountSettings() {
    hapticService?.trigger("selection");
    onModuleChange?.("settings" as ModuleId);
    closeDrawer();
  }

  // A picture or video someone sent: the device's own chooser, then the one
  // open path (the sequence inside the file, else the card's QR).
  let sentFileInput = $state<HTMLInputElement | null>(null);

  function handleOpenSentFile() {
    hapticService?.trigger("selection");
    sentFileInput?.click();
  }

  async function handleSentFileChosen(event: Event) {
    const input = event.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared so choosing the same file again still reports a change.
    input.value = "";
    if (!file) return;
    closeDrawer();
    const { openSentFile } = await import(
      "#lib/shared/share/services/open-sent-file.js"
    );
    await openSentFile(file, "picker");
  }

  function handleWhatsNew() {
    closeDrawer();
    void whatsNewState.openManual();
  }

  // Phones still in a browser tab only; the card itself picks the install path.
  function handleGetTheApp() {
    closeDrawer();
    installNudge.openFromMenu();
  }

  function handleProfileTap() {
    hapticService?.trigger("selection");
    onModuleChange?.("settings" as ModuleId);
    closeDrawer();
    // Navigate to profile tab after settings module loads
    setTimeout(() => {
      import("../state/navigation-state.svelte").then(({ navigationState }) => {
        navigationState.setActiveTab("profile");
      });
    }, 50);
  }

  async function handleSignOut() {
    hapticService?.trigger("selection");
    closeDrawer();
    try {
      await authState.signOut();
    } catch (error) {
      console.error("Sign out failed:", error);
    }
  }

  // Listen for custom event from primary navigation
  onMount(() => {
    const handleToggleEvent = () => {
      if (isOpen) {
        closeDrawer();
      } else {
        openDrawer();
      }
    };
    window.addEventListener("module-switcher-toggle", handleToggleEvent);

    return () => {
      window.removeEventListener("module-switcher-toggle", handleToggleEvent);
    };
  });
</script>

<!-- Drawer Component -->
<Drawer
  bind:isOpen
  ariaLabel={t("nav_ui_module_navigation_menu")}
  class="module-switcher-drawer"
  backdropClass="module-switcher-backdrop"
  placement={drawerPlacement}
  showHandle={drawerPlacement === "bottom"}
  closeOnBackdrop={true}
>
  <div class="module-switcher-container" bind:this={drawerContainer}>
    <!-- Header -->
    <div class="module-switcher-header">
      <button
        type="button"
        class="drill-back-button"
        class:visible={selectedModule !== null}
        data-navigation-header="back"
        aria-label={t("nav_ui_back_to_all_modules")}
        aria-hidden={selectedModule === null}
        disabled={selectedModule === null}
        tabindex={selectedModule === null ? -1 : 0}
        onclick={handleDrillBack}
      >
        <i class="fas fa-arrow-left" aria-hidden="true"></i>
      </button>
      <div class="header-content" data-navigation-header="title">
        <Crossfade key={selectedModuleId}>
          <h2>
            {selectedModule
              ? t(selectedModule.labelKey)
              : t("nav_ui_navigation")}
          </h2>
        </Crossfade>
        <div class="current-location">
              <div class="module-name">
                <Crossfade key={selectedModuleId ?? localizedCurrentModuleName}>
                  {selectedModule
                    ? t("nav_ui_choose_a_destination")
                    : t("nav_current_module", {
                        module: localizedCurrentModuleName,
                      })}
                </Crossfade>
              </div>
            </div>
      </div>
      <button
        class="close-button"
        data-navigation-header="close"
        onclick={closeDrawer}
        aria-label={t("nav_ui_close_menu")}
      >
        <i class="fas fa-times" aria-hidden="true"></i>
      </button>
    </div>

    <!-- Content: sized by the list; scrolls only at the sheet's height cap.
         Drill-in and back return to the top when the incoming list starts
         (introstart does not bubble, so listen in the capture phase). A reset
         on click would jump the outgoing list while it is still fading. -->
    <div
      class="module-switcher-content themed-scrollbar"
      bind:this={listScroller}
      onintrostartcapture={resetListScroll}
    >
      <Crossfade
        key={selectedModuleId ?? "__modules__"}
        mode="swap"
        motion="step"
        direction={drillDirection}
        duration={DURATION.normal}
        animateHeight={true}
      >
        <div class="navigator-body">
          {#if selectedModule}
            <ModuleDestinationList
              module={selectedModule}
              sections={selectedSections}
              {currentModule}
              currentSection={navigationState.currentModule === "settings" &&
              (navigationState.activeTab === "keyboard" ||
                navigationState.activeTab === "release-notes")
                ? "preferences"
                : navigationState.activeTab}
              moduleHomeActive={navigationState.isModuleHomeOpen(
                selectedModule.id
              )}
              onSelect={handleDestinationSelect}
            />
          {:else}
            <ModuleList
              {currentModule}
              {modules}
              onModuleSelect={handleModuleSelect}
            />
          {/if}
        </div>
      </Crossfade>
    </div>

    <!-- Open a sent file: one row between the modules and the account. -->
    <div class="open-file-slot">
      <button
        type="button"
        class="open-file-row"
        onclick={handleOpenSentFile}
      >
        <i class="fas fa-folder-open" aria-hidden="true"></i>
        <span>{t("nav_open_sent_file")}</span>
      </button>
      <input
        bind:this={sentFileInput}
        class="open-file-input"
        type="file"
        accept="image/*,video/mp4"
        tabindex="-1"
        aria-hidden="true"
        onchange={handleSentFileChosen}
      />
    </div>

    <!-- Account Footer -->
    <div class="account-footer-slot">
          <div class="account-footer">
            <AccountRow
              variant="drawer"
              onSignIn={handleSignIn}
              onclick={userPreviewState.isActive
                ? undefined
                : isFullAccount
                  ? handleProfileTap
                  : closeDrawer}
            />
            <Crossfade key={isFullAccount} animateHeight>
              <div
                class="account-footer-actions"
                class:full-account={isFullAccount}
              >
                {#if isFullAccount}
                  <button
                    class="drawer-action inbox"
                    onclick={handleInboxClick}
                    aria-label={t("module_inbox")}
                  >
                    <div class="drawer-action-icon-wrapper">
                      <i class="fas fa-inbox" aria-hidden="true"></i>
                      {#if hasUnread && unreadCount > 0}
                        <div class="drawer-unread-badge" transition:popIn>
                          <Crossfade key={unreadCount}
                            >{unreadCount > 99 ? "99+" : unreadCount}</Crossfade
                          >
                        </div>
                      {/if}
                    </div>
                    <span>{t("module_inbox")}</span>
                  </button>
                {/if}
                {#if installNudge.menuVisible}
                  <button
                    class="drawer-action get-app"
                    onclick={handleGetTheApp}
                    aria-label={t("nav_get_the_app")}
                  >
                    <i class="fas fa-mobile-alt" aria-hidden="true"></i>
                    <span>{t("nav_get_the_app")}</span>
                  </button>
                {/if}
                <button
                  class="drawer-action"
                  onclick={handleAccountSettings}
                  aria-label={t("module_settings")}
                >
                  <i class="fas fa-cog" aria-hidden="true"></i>
                  <span>{t("module_settings")}</span>
                </button>
                <button
                  class="drawer-action release-notes"
                  onclick={handleWhatsNew}
                  aria-label={t("nav_ui_open_release_notes")}
                >
                  <i class="fas fa-gift" aria-hidden="true"></i>
                  <span
                    >{t("tab_settings_release_notes")}<ReleaseUnreadDot /></span
                  >
                </button>
                <button
                  class="drawer-action support"
                  onclick={() => supportModalState.show()}
                  aria-label={t("tab_community_support")}
                >
                  <i class="fas fa-heart" aria-hidden="true"></i>
                  <span>{t("tab_community_support")}</span>
                </button>
                {#if isFullAccount}
                  <button
                    class="drawer-action sign-out"
                    onclick={handleSignOut}
                    aria-label={t("nav_ui_sign_out")}
                  >
                    <i class="fas fa-sign-out-alt" aria-hidden="true"></i>
                    <span>{t("nav_ui_sign_out")}</span>
                  </button>
                {/if}
              </div>
            </Crossfade>
          </div>
    </div>
  </div>
</Drawer>

<style>
  :global(.module-switcher-drawer) {
    /* Drawer fills viewport appropriately based on placement */
    --sheet-bg: var(--theme-panel-bg);
    --sheet-filter: blur(24px) saturate(140%);
    --sheet-border: 1px solid var(--theme-stroke);
    --sheet-radius-large: 20px;
    box-sizing: border-box;
  }

  /* Bottom placement: the sheet is as tall as its header, list, and footer,
     up to the height cap, and no wider than 720px. Past that it sits against
     the start edge, the corner the menu button lives in, so it rises from
     where it was opened. The list region scrolls at the cap. */
  :global(.module-switcher-drawer[data-placement="bottom"]) {
    --sheet-max-height: 100dvh;
    --sheet-max-width: 720px;
    --sheet-min-height: 0px;
    --sheet-margin-inline: 0 auto;
  }

  @media (min-width: 700px) and (min-height: 500px) {
    :global(.module-switcher-drawer[data-placement="bottom"]) {
      --sheet-max-height: 85dvh;
      border-radius: var(--sheet-radius-large, 20px)
        var(--sheet-radius-large, 20px) 0 0;
    }
  }

  /* Left placement: Full height, partial width.
     top/bottom/height are the Drawer left defaults (dropped). Width routes
     through --sheet-width; max-width has no var so it stays (Drawer left
     doesn't set max-width, so it wins on its own). */
  :global(.module-switcher-drawer[data-placement="left"]) {
    --sheet-width: 320px;
    max-width: 85vw;
  }

  :global(.module-switcher-backdrop) {
    --sheet-backdrop-bg: rgba(0, 0, 0, 0.4);
    --sheet-backdrop-filter: blur(3px);
  }

  /* Drawer inner fills available height. The bottom sheet is content-sized
     (--sheet-min-height: 0px), so this chain must keep flex-basis AUTO: with
     `flex: 1` (basis 0%) WebKit sizes the sheet from a 0px basis and the menu
     opens on iPhones as a bare grab handle. See Drawer.css .drawer-inner. */
  :global(.drawer-content.module-switcher-drawer .drawer-inner) {
    overflow: hidden;
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
  }

  .module-switcher-container {
    display: flex;
    flex-direction: column;
    width: 100%;
    flex: 1 1 auto;
    min-height: 0;
  }

  .module-switcher-header {
    display: grid;
    grid-template-columns: var(--min-touch-target) minmax(0, 1fr) var(
        --min-touch-target
      );
    align-items: center;
    padding: 16px 16px 14px; /* Adjusted for larger close button */
    border-bottom: 1px solid var(--theme-stroke);
    flex-shrink: 0;
    gap: 16px; /* More space between header content and close button */
    position: relative;
  }

  /* Subtle gradient accent at top of header */
  .module-switcher-header::before {
    content: "";
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 1px;
    background: linear-gradient(
      90deg,
      transparent,
      color-mix(in srgb, var(--theme-accent) 30%, transparent),
      color-mix(
        in srgb,
        var(--theme-accent-strong, var(--theme-accent-strong)) 30%,
        transparent
      ),
      transparent
    );
  }

  .header-content {
    min-width: 0;
  }

  .drill-back-button {
    width: var(--min-touch-target);
    height: var(--min-touch-target);
    display: grid;
    place-items: center;
    border: 1px solid transparent;
    border-radius: 12px;
    background: transparent;
    color: var(--theme-text-dim);
    cursor: pointer;
    opacity: 0;
    pointer-events: none;
    transition:
      opacity var(--transition-normal),
      background-color var(--transition-normal),
      border-color var(--transition-normal),
      color var(--transition-normal);
  }

  .drill-back-button.visible {
    opacity: 1;
    pointer-events: auto;
  }

  .drill-back-button:hover {
    border-color: var(--theme-stroke);
    background: var(--theme-card-hover-bg);
    color: var(--theme-text);
  }

  .drill-back-button:focus-visible {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  .module-switcher-header h2 {
    margin: 0 0 4px 0;
    font-size: var(--font-size-xl); /* Larger, more prominent on mobile */
    font-weight: 700;
    color: var(--theme-text, var(--theme-text));
    letter-spacing: -0.01em;
  }

  .current-location {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(
      --font-size-sm
    ); /* Increased from 12px for better mobile readability */
    color: var(--theme-text-dim, var(--theme-text-dim));
  }

  .module-name {
    font-weight: 600;
    color: var(
      --theme-text,
      rgba(255, 255, 255, 0.75)
    ); /* Slightly more prominent */
  }

  /* Close button - accessible touch target (50px minimum) */
  .close-button {
    width: var(
      --min-touch-target
    ); /* Increased from 36px for proper touch target */
    height: var(
      --min-touch-target
    ); /* Increased from 36px for proper touch target */
    border-radius: 12px; /* Slightly larger to match new size */
    background: transparent;
    border: 1px solid var(--theme-stroke);
    color: var(--theme-text-dim, var(--theme-text-dim));
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    font-size: var(--font-size-base); /* Slightly larger icon */
    transition:
      background-color var(--transition-normal),
      border-color var(--transition-normal),
      color var(--transition-normal),
      transform var(--transition-normal);
    flex-shrink: 0;
  }

  .close-button:hover {
    background: var(--theme-card-hover-bg);
    border-color: var(--theme-stroke-strong, var(--theme-stroke));
    color: var(--theme-text);
  }

  .close-button:active {
    transform: scale(0.95);
    background: var(--theme-card-hover-bg, var(--theme-card-bg));
  }

  /* Shrinks below its content only when the sheet hits its height cap; the
     header and footer never shrink. The gutter is reserved on both edges so
     the grid width (and so its column count) never flips when a scrollbar
     appears. */
  .module-switcher-content {
    flex: 0 1 auto;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    overscroll-behavior-y: contain;
    scrollbar-gutter: stable both-edges;
    -webkit-overflow-scrolling: touch;
  }

  .navigator-body {
    box-sizing: border-box;
    padding: 12px 20px 16px;
  }

  /* Landscape mobile - optimize for left drawer */
  @media (max-height: 600px) and (orientation: landscape) {
    .module-switcher-header {
      padding: 12px 14px 10px;
    }

    .module-switcher-header h2 {
      font-size: var(--font-size-lg); /* Keep it readable in landscape */
    }

    .current-location {
      font-size: var(--font-size-compact);
    }

    .navigator-body {
      padding: 10px 16px 12px;
    }

    /* A phone on its side: one 280px column showed two sections and left
       the rest in a strip that had to scroll. The drawer is wider, the
       sections run in one row under the header, and the open-file row and
       the account share the row beneath, so the drawer is filled from top
       to bottom with no blank column. */
    :global(.module-switcher-drawer[data-placement="left"]) {
      --sheet-width: min(40rem, 88vw);
    }

    :global(.module-switcher-drawer[data-placement="left"])
      .module-switcher-container {
      display: grid;
      grid-template-columns: minmax(0, 2fr) minmax(0, 3fr);
      grid-template-rows: auto minmax(0, 1fr) auto;
      grid-template-areas:
        "header header"
        "content content"
        "file account";
    }

    :global(.module-switcher-drawer[data-placement="left"])
      .module-switcher-header {
      grid-area: header;
    }

    :global(.module-switcher-drawer[data-placement="left"])
      .module-switcher-content {
      grid-area: content;
      align-self: center;
    }

    /* The sections grow into the height the row leaves them, so they fill
       the drawer instead of floating in a band of empty space. Only while
       they fit in one row (up to five); a longer list keeps its size and
       scrolls in its own area. */
    :global(.module-switcher-drawer[data-placement="left"])
      .module-switcher-content
      :global(.module-grid:not(:has(> .module-cell:nth-child(6))) > .module-cell) {
      min-height: clamp(84px, 100dvh - 236px, 172px);
    }

    /* Open-a-file is as tall as the account beside it, a tile like the
       sections above, so no gap opens over it. */
    :global(.module-switcher-drawer[data-placement="left"]) .open-file-slot {
      grid-area: file;
      align-self: stretch;
      display: flex;
      padding: 10px 0 max(12px, env(safe-area-inset-bottom)) 16px;
    }

    :global(.module-switcher-drawer[data-placement="left"]) .open-file-row {
      flex: 1 1 auto;
      flex-direction: column;
      justify-content: center;
      gap: 6px;
      text-align: center;
    }

    :global(.module-switcher-drawer[data-placement="left"])
      .account-footer-slot {
      grid-area: account;
      align-self: end;
    }

    :global(.module-switcher-drawer[data-placement="left"]) .account-footer {
      border-top: none;
      padding-inline: 10px 16px;
    }
  }

  /* Portrait mobile - maintain readability */
  @media (max-width: 500px) and (orientation: portrait) {
    .module-switcher-header {
      padding: 14px 14px 12px;
    }

    .module-switcher-header h2 {
      font-size: var(
        --font-size-lg
      ); /* Slightly smaller on very small screens */
    }

    .current-location {
      font-size: var(--font-size-sm); /* Maintain readability */
    }

    .navigator-body {
      padding: 12px 16px 16px;
    }

    .account-footer {
      padding-inline: 16px;
    }
  }

  /* Widescreen bottom drawer: tighten padding so content is compact */
  @media (min-width: 700px) and (min-height: 500px) {
    .module-switcher-header {
      padding: 12px 16px 10px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .close-button,
    .drill-back-button {
      transition: none;
    }

    .close-button:active {
      transform: none;
    }
  }

  @media (prefers-contrast: high) {
    :global(.module-switcher-drawer) {
      --sheet-bg: rgba(0, 0, 0, 0.98);
      --sheet-border: 2px solid white;
    }

    .close-button {
      background: rgba(255, 255, 255, 0.95);
      border: 2px solid white;
      color: black;
    }
  }

  /* Same surface, radius and states as the account row below it. */
  .open-file-slot {
    flex-shrink: 0;
    padding: 0 20px 10px;
  }

  .open-file-row {
    display: flex;
    align-items: center;
    gap: 12px;
    box-sizing: border-box;
    width: 100%;
    min-height: var(--min-touch-target);
    padding: 8px 16px;
    border: 1px solid var(--theme-stroke);
    border-radius: 14px;
    background: var(--theme-card-bg);
    color: var(--theme-text);
    font-size: var(--font-size-sm, 14px);
    font-weight: 600;
    text-align: left;
    cursor: pointer;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      transform var(--transition-fast);
  }

  .open-file-row i {
    flex-shrink: 0;
    width: 20px;
    color: var(--theme-accent);
    font-size: var(--font-size-base, 16px);
    text-align: center;
  }

  .open-file-row span {
    min-width: 0;
    overflow-wrap: anywhere;
  }

  .open-file-row:hover {
    background: var(--theme-card-hover-bg);
    border-color: var(--theme-stroke-strong);
  }

  .open-file-row:active {
    transform: scale(0.98);
  }

  .open-file-row:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--theme-accent) 70%, transparent);
    outline-offset: 2px;
  }

  .open-file-input {
    display: none;
  }

  @media (max-width: 480px) and (orientation: portrait) {
    .open-file-slot {
      padding-inline: 16px;
    }
  }

  @media (max-height: 600px) and (orientation: landscape) {
    .open-file-slot {
      padding: 0 6px 6px;
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .open-file-row {
      transition: none;
    }

    .open-file-row:active {
      transform: none;
    }
  }

  .account-footer-slot {
    flex-shrink: 0;
    /* The side drawer is full height; keep the footer at its bottom edge. */
    margin-top: auto;
  }

  .account-footer {
    padding: 10px 20px max(12px, env(safe-area-inset-bottom));
    border-top: 1px solid var(--theme-stroke);
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .drawer-action {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 5px;
    flex: 1;
    box-sizing: border-box; /* Keep padding and borders inside each equal share. */
    min-width: 0; /* allow equal narrow columns to shrink without overflow */
    min-height: var(--min-touch-target, 50px);
    padding: 6px 4px;
    background: var(--theme-card-bg);
    border: 1px solid var(--theme-stroke);
    border-radius: 12px;
    color: var(--theme-text-dim);
    cursor: pointer;
    font-size: var(--font-size-sm, 14px);
    font-weight: 500;
    transition:
      background-color var(--transition-fast),
      border-color var(--transition-fast),
      color var(--transition-fast),
      transform var(--transition-fast);
  }

  /* Every label reserves two lines so icons stay aligned when Release Notes
     wraps in the five-button signed-in footer. A word wider than its button
     (German "Versionshinweise" at 360 wide) breaks at a hyphen, never a
     lone letter on the second line. */
  .drawer-action > span {
    font-size: var(--font-size-compact, 12px);
    line-height: 1.05;
    min-height: 2.1em;
    display: grid;
    place-items: center;
    text-align: center;
    max-width: 100%;
    hyphens: auto;
    overflow-wrap: break-word;
  }

  .drawer-action:hover {
    background: var(--theme-card-hover-bg);
    border-color: var(--theme-stroke-strong);
    color: var(--theme-text);
  }

  .drawer-action:active {
    transform: scale(0.97);
  }

  .drawer-action:focus-visible {
    outline: 2px solid color-mix(in srgb, var(--theme-accent) 70%, transparent);
    outline-offset: 2px;
  }

  .drawer-action i {
    font-size: var(--font-size-base, 16px);
  }

  /* Inbox - blue accent */
  .drawer-action.inbox {
    color: var(--semantic-info, #3b82f6);
    border-color: color-mix(
      in srgb,
      var(--semantic-info, #3b82f6) 25%,
      transparent
    );
  }

  .drawer-action.inbox:hover {
    background: color-mix(
      in srgb,
      var(--semantic-info, #3b82f6) 10%,
      transparent
    );
    border-color: color-mix(
      in srgb,
      var(--semantic-info, #3b82f6) 40%,
      transparent
    );
  }

  /* Sign Out - red by default */
  .drawer-action.sign-out {
    color: var(--semantic-error, #ef4444);
    border-color: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 25%,
      transparent
    );
  }

  .drawer-action.sign-out:hover {
    background: color-mix(in srgb, var(--semantic-error) 10%, transparent);
    border-color: color-mix(in srgb, var(--semantic-error) 40%, transparent);
  }

  .drawer-action.support {
    text-decoration: none;
  }
  .drawer-action.support i {
    color: #f472b6; /* warm pink heart */
  }
  .drawer-action.support:hover {
    border-color: color-mix(in srgb, #f472b6 40%, transparent);
  }

  .drawer-action.release-notes i {
    color: var(--theme-accent);
  }

  .drawer-action.get-app {
    color: var(--theme-text);
    border-color: color-mix(in srgb, var(--theme-accent) 45%, transparent);
  }

  .drawer-action.get-app i {
    color: var(--theme-accent);
  }

  .drawer-action.get-app:hover {
    background: color-mix(in srgb, var(--theme-accent) 12%, transparent);
  }

  .drawer-action.release-notes:hover {
    border-color: color-mix(in srgb, var(--theme-accent) 40%, transparent);
  }

  .account-footer-actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 3rem), 1fr));
    align-items: stretch;
    gap: 8px;
  }

  /* A 280px landscape drawer cannot hold five useful columns. Three actions
     stay on the first row; Support and Sign Out sit centered beneath them. */
  @media (max-height: 600px) and (orientation: landscape) {
    .account-footer {
      padding: 6px;
      gap: 0;
    }

    .account-footer-actions,
    .account-footer-actions.full-account {
      display: flex;
      gap: 4px;
    }

    .drawer-action {
      min-height: var(--min-touch-target);
      padding: 4px;
      gap: 0;
      border-radius: 10px;
    }

    .drawer-action > span {
      display: none;
    }
  }

  .drawer-action-icon-wrapper {
    position: relative;
  }

  /* Unread count as a badge pinned to the icon corner — min-width keeps
     the icon steady when the count grows from 1 to 2+ digits (no shift). */
  .drawer-unread-badge {
    position: absolute;
    top: -7px;
    right: -10px;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    justify-content: center;
    border-radius: 999px;
    background: var(--semantic-error, #ef4444);
    color: #fff;
    font-size: 10px;
    font-weight: 700;
    line-height: 1;
    font-variant-numeric: tabular-nums;
  }

  @media (prefers-reduced-motion: reduce) {
    .drawer-action {
      transition: none;
    }
  }
</style>
