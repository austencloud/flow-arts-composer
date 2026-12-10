<!--
  The one sequence-viewer header. SequenceViewerShell owns where it appears;
  this component owns the header's identity, responsive action hierarchy, and
  visual language. Hosts provide callbacks instead of rebuilding the chrome.
-->
<script lang="ts">
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import type { OrchestratorContext } from "../domain/viewer-orchestrator-context";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import type { ShareActionMenuItem } from "#lib/shared/share/domain/models/share-action-menu.js";
  import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
  import RobustAvatar from "#lib/shared/components/avatar/RobustAvatar.svelte";
  import WordHeader from "#lib/shared/animation-engine/components/layers/WordHeader.svelte";
  import { deriveHeaderPatternGlyphs } from "#lib/shared/foundation/domain/sequence-patterns/header-pattern-glyphs.js";
  import { deriveTurnLabel } from "#lib/shared/foundation/domain/sequence-patterns/turn-pattern.js";
  import TkaLabel from "#lib/shared/components/TkaLabel.svelte";
  import WordActionMenu, {
    type WordActionTrigger,
  } from "#lib/shared/choreo-card/components/WordActionMenu.svelte";
  import ShareActionMenu from "#lib/shared/share/components/ShareActionMenu.svelte";
  import { resolveSequenceIdentityTitle } from "../services/viewer-title";
  import MotionVisibilityToggle from "./MotionVisibilityToggle.svelte";
  import ViewerOverflowMenu from "./ViewerOverflowMenu.svelte";
  import PropViewingControl from "#lib/shared/browse/components/PropViewingControl.svelte";
  import {
    resolveViewingProps,
    viewingPropLabel,
  } from "#lib/shared/foundation/services/prop-viewing.js";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import { getMotionColor } from "#lib/shared/utils/svg-color-utils.js";
  import { HandSide } from "#lib/shared/pictograph/shared/domain/enums/pictograph-enums.js";
  import { growFade } from "#lib/shared/transitions/motion.js";
  import { DURATION } from "#lib/shared/transitions/transitions.js";
  import type { RemixSource } from "../state/viewer-shell-interaction-state.svelte";
  import { beforeNavigate } from "$app/navigation";
  import { composerIntent } from "#lib/shared/landing/services/composer-prefetch.js";

  const handColors = $derived(
    getSettings().primaryPropColors ?? {
      left: getMotionColor(
        HandSide.LEFT,
        getSettings().darkMode ? "dark" : "light"
      ),
      right: getMotionColor(
        HandSide.RIGHT,
        getSettings().darkMode ? "dark" : "light"
      ),
    }
  );

  interface HeaderNavigation {
    label: string;
  }

  interface GuideAction {
    label: string;
    onSelect: () => void;
  }

  interface ExportSettingsAction {
    expanded: boolean;
    onToggle: () => void;
  }

  type OverflowOpenReason = "trigger" | "item" | "backdrop" | "escape" | "tab";

  interface Props {
    ctx: OrchestratorContext;
    sequence: SequenceData;
    isMobile: boolean;
    viewerWidth: number;
    onClose: () => void;
    hidden?: boolean;
    embedded?: boolean;
    demoScanProps?: boolean;
    navigation?: HeaderNavigation;
    /** A non-word title that outranks `sequence.word` — e.g. a tunnel's own
     *  name, which is a composition (cast, formation, props) rather than a
     *  single alphabet word. When set, the header shows this text instead of
     *  the glyph-rendered word, and word-specific actions (copy, read aloud)
     *  are disabled: they operate on a TKA word, and this title is not one. */
    titleOverride?: string | null;
    openAppHref?: string;
    onAccountSignIn?: () => void;
    onAccountOpenApp?: () => void;
    guideAction?: GuideAction | null;
    isFavorite: boolean;
    onFavoriteToggle?: () => void;
    isSaved: boolean;
    isSaving: boolean;
    onSave?: () => void;
    onAddToCollection?: () => void;
    onRemix?: (source: RemixSource) => void;
    /**
     * Keep Remix out of the dots menu on a compact header and show it as its
     * own button beside Share, so a phone visitor can see a way to make their
     * own without opening a menu. The standalone sequence page turns it on.
     */
    promoteRemix?: boolean;
    /** The host's words for the Remix button, such as the sequence page's
     *  "Edit this"; absent keeps "Remix". */
    remixWording?: { label: string; ariaLabel: string } | null;
    onPracticeToggle?: () => void;
    /**
     * The share panel is open; Share closes it again. Escape then belongs to
     * the panel's close button, so leaving the viewer stops claiming it.
     */
    sharePanelOpen?: boolean;
    canToggleMotionVisibility?: boolean;
    onMotionToggleLeft?: () => void;
    onMotionToggleRight?: () => void;
    onVideoUpload?: () => void;
    isPublished: boolean;
    onPublish?: () => void;
    onUnpublish?: () => void;
    onDeleteRequest?: () => void;
    onOpenApp?: () => void;
    onOverflowOpenChange?: (open: boolean, reason: OverflowOpenReason) => void;
    exportSettings?: ExportSettingsAction | null;
    shareActions: readonly ShareActionMenuItem[];
    shareStatusMessage?: string;
    onShareActionSelect: (actionId: string) => void;
  }

  let {
    ctx,
    sequence,
    isMobile,
    viewerWidth,
    onClose,
    hidden = false,
    embedded = false,
    demoScanProps = false,
    navigation,
    titleOverride = null,
    openAppHref,
    onAccountSignIn,
    onAccountOpenApp,
    guideAction = null,
    isFavorite,
    onFavoriteToggle,
    isSaved,
    isSaving,
    onSave,
    onAddToCollection,
    onRemix,
    promoteRemix = false,
    remixWording = null,
    onPracticeToggle,
    sharePanelOpen = false,
    canToggleMotionVisibility = false,
    onMotionToggleLeft,
    onMotionToggleRight,
    onVideoUpload,
    isPublished,
    onPublish,
    onUnpublish,
    onDeleteRequest,
    onOpenApp,
    onOverflowOpenChange,
    exportSettings = null,
    shareActions,
    shareStatusMessage = "",
    onShareActionSelect,
  }: Props = $props();

  const patternDescriptionId = $props.id();

  const FULL_CHROME_MIN_WIDTH = 1080;
  const LABELLED_CHROME_MIN_WIDTH = 1840;
  const GENEROUS_CHROME_MIN_WIDTH = 2200;

  const compactChrome = $derived(
    isMobile || viewerWidth < FULL_CHROME_MIN_WIDTH
  );
  const labelledChrome = $derived(
    !compactChrome &&
      viewerWidth >=
        (navigation ? GENEROUS_CHROME_MIN_WIDTH : LABELLED_CHROME_MIN_WIDTH)
  );
  const remixLabel = $derived(remixWording?.label ?? t("viewer_ui_remix"));
  const remixAriaLabel = $derived(
    remixWording?.ariaLabel ?? t("viewer_header_remix_sequence")
  );
  const showCompactRemix = $derived(
    compactChrome && promoteRemix && !!onRemix && !ctx.practiceActive
  );

  // The compact Remix button keeps its label only while the header has room
  // for it. The sides never shrink, so a label that does not fit would squeeze
  // the word (a QR visit's sign-in chip on a small phone, a long translation).
  // The sum leaves the label itself out, so showing or hiding it never changes
  // the answer.
  /** Matches `.header-side` gap. */
  const HEADER_SIDE_GAP = 6;
  /**
   * The word slot is 72px on small phones (the 420px rule below). The label
   * may take up to 8px of it: a short word keeps its size and a long one
   * shrinks a little. Past that the button shows only its icon.
   */
  const WORD_SLOT_FLOOR = 64;
  /** The button's 1px border on each side; the sizer measures inside it. */
  const REMIX_BORDERS = 2;
  let headerEl = $state<HTMLElement>();
  let headerBox = $state<DOMRectReadOnly>();
  let leftSideWidth = $state(0);
  let rightSideWidth = $state(0);
  let remixButtonWidth = $state(0);
  let remixLabelledWidth = $state(0);
  const remixLabelled = $derived.by(() => {
    if (!showCompactRemix || !headerEl || !headerBox || !remixLabelledWidth) {
      return true;
    }
    const columnGap = parseFloat(getComputedStyle(headerEl).columnGap) || 0;
    const otherRight =
      rightSideWidth -
      remixButtonWidth -
      (remixButtonWidth ? HEADER_SIDE_GAP : 0);
    const room =
      headerBox.width -
      leftSideWidth -
      WORD_SLOT_FLOOR -
      2 * columnGap -
      otherRight -
      HEADER_SIDE_GAP;
    return room >= remixLabelledWidth + REMIX_BORDERS;
  });

  // Remix leaves for Create, which loads the whole app; on a phone that takes
  // a while, and the button used to sit there as if nothing had happened. A
  // press arms it. Once the trip it starts is under way the icon turns into a
  // spinner, further presses are ignored, and a trip that is cancelled or
  // fails puts the icon back. A host whose Remix stays on the page never
  // starts a trip, so its button never spins. `composerIntent` on the buttons
  // starts fetching the app's code as soon as a finger lands on them.
  let remixArmed = false;
  let remixOpening = $state(false);
  function pressRemix(source: RemixSource): void {
    if (remixOpening || !onRemix) return;
    remixArmed = true;
    onRemix(source);
  }
  beforeNavigate((navigation) => {
    if (!remixArmed) return;
    remixArmed = false;
    remixOpening = true;
    navigation.complete.catch(() => {
      remixOpening = false;
    });
  });

  const hasAccountEntry = $derived(
    !!openAppHref && !!onAccountSignIn && !embedded
  );
  const showOpenAppAction = $derived(
    !!onOpenApp && !(hasAccountEntry && authState.isFullAccount)
  );
  const identityWord = $derived(resolveSequenceIdentityTitle(sequence));
  const trimmedTitleOverride = $derived(titleOverride?.trim() || "");
  /** Plain-text title actually shown in the slot: the override when present,
   *  else the word identity. */
  const displayTitle = $derived(trimmedTitleOverride || identityWord);
  /** True only when the slot is showing `sequence.word` itself — gates the
   *  glyph renderer and the word-specific actions in the menu below. */
  const isWordTitle = $derived(!trimmedTitleOverride && !!sequence.word);
  const headerPatterns = $derived(
    isWordTitle ? deriveHeaderPatternGlyphs(sequence) : null
  );
  const patternDescription = $derived.by(() => {
    const descriptions: string[] = [];
    if (headerPatterns?.turnGlyphEntries?.length) {
      descriptions.push(
        t("viewer_ui_turn_pattern_label", {
          pattern: deriveTurnLabel(headerPatterns.turnGlyphEntries),
        })
      );
    }
    if (headerPatterns?.reversalGlyph) {
      const { sequence: symbols, period } = headerPatterns.reversalGlyph;
      descriptions.push(
        t("viewer_ui_reversal_pattern_label", {
          pattern: symbols.slice(0, period),
        })
      );
    }
    return descriptions.length
      ? descriptions.join(t("pictograph_desc_sentence_end")).trim()
      : undefined;
  });
  const activeWordStepNumber = $derived(
    ctx.editingPane !== "image" &&
      ctx.highlightedStepIndex !== null &&
      ctx.highlightedStepIndex >= 0
      ? ctx.highlightedStepIndex + 1
      : null
  );
  const hasDirectVisibilityAction = $derived(!!onPublish || !!onUnpublish);
  const hasContextActions = $derived(
    canToggleMotionVisibility ||
      !!onAddToCollection ||
      hasDirectVisibilityAction ||
      !!onVideoUpload ||
      showOpenAppAction ||
      !!onDeleteRequest
  );
  const hasRightActions = $derived(
    (hasAccountEntry && !!openAppHref) || !!exportSettings || !embedded
  );

  let shareMenuOpen = $state(false);
  const propViewing = $derived({
    sequence,
    collectionPropType: ctx.collectionPropType,
  });
  const showViewingProps = $derived(
    !hidden &&
      !demoScanProps &&
      (ctx.leftPropType !== "hand" || ctx.rightPropType !== "hand")
  );
  const viewingLabel = $derived(
    viewingPropLabel(
      demoScanProps && ctx.leftPropType && ctx.rightPropType
        ? {
            leftPropType: ctx.leftPropType,
            rightPropType: ctx.rightPropType,
            catDogMode: ctx.catDogModeEnabled ?? false,
          }
        : resolveViewingProps(getSettings(), sequence, ctx.collectionPropType)
            .config
    )
  );

  function handleVisibilityAction(): void {
    if (isPublished) onUnpublish?.();
    else onPublish?.();
  }
</script>

<header
  style:--motion-left-color={handColors.left}
  style:--motion-right-color={handColors.right}
  class="viewer-header"
  class:compact={compactChrome}
  class:labelled={labelledChrome}
  class:with-navigation={!!navigation}
  class:word-roomy={!hasRightActions}
  data-hidden={hidden}
  bind:this={headerEl}
  bind:contentRect={headerBox}
>
  <div class="header-side header-left" bind:offsetWidth={leftSideWidth}>
    {#if ctx.practiceActive}
      {#if onPracticeToggle}
        <button
          type="button"
          class="viewer-action practice-exit"
          onclick={onPracticeToggle}
          aria-label={t("viewer_ui_exit_practice_mode")}
          title={t("viewer_ui_exit_practice_mode")}
        >
          <i class="fas fa-arrow-left" aria-hidden="true"></i>
          <span class="action-label">{t("viewer_ui_exit_practice_mode")}</span>
        </button>
      {/if}
      {#if compactChrome && showViewingProps}
        <ViewerOverflowMenu
          variant="header"
          dropDown
          align="left"
          {propViewing}
          propsSummary={viewingLabel}
          onOpenChange={onOverflowOpenChange}
        />
      {/if}
    {:else}
      {#if navigation}
        <button
          type="button"
          class="viewer-action navigation-action"
          data-escape-shortcut={!sharePanelOpen || undefined}
          data-escape-shortcut-label={t("viewer_sequence_viewer")}
          onclick={onClose}
          aria-label={navigation.label}
          title={navigation.label}
        >
          <i class="fas fa-arrow-left" aria-hidden="true"></i>
        </button>
      {/if}

      {#if !compactChrome}
        {#if onFavoriteToggle}
          <button
            type="button"
            class="viewer-action core-action favorite-action"
            class:favorite-active={isFavorite}
            onclick={onFavoriteToggle}
            aria-label={isFavorite
              ? t("viewer_header_remove_favorite")
              : t("viewer_header_add_favorite")}
            aria-pressed={isFavorite}
            title={isFavorite
              ? t("viewer_header_favorited")
              : t("viewer_header_favorite")}
          >
            <i class="{isFavorite ? 'fas' : 'far'} fa-heart" aria-hidden="true"
            ></i>
            <span class="action-label">{t("viewer_header_favorite")}</span>
          </button>
        {/if}

        {#if onSave}
          <button
            type="button"
            class="viewer-action core-action save-action"
            class:saved={isSaved}
            class:saving={isSaving}
            data-save-shortcut={!isSaved ? "" : undefined}
            onclick={onSave}
            disabled={isSaved || isSaving}
            aria-label={isSaving
              ? t("viewer_header_saving_to_library")
              : isSaved
                ? t("viewer_header_saved_to_library")
                : t("viewer_header_save_to_library")}
            title={isSaving
              ? t("viewer_header_saving_to_library")
              : isSaved
                ? t("viewer_header_saved_to_library")
                : t("viewer_header_save_to_library")}
          >
            <i
              class="fas {isSaving
                ? 'fa-spinner fa-spin'
                : isSaved
                  ? 'fa-check'
                  : 'fa-bookmark'}"
              aria-hidden="true"
            ></i>
            <span class="action-label stable-label" aria-live="polite">
              <span class="label-sizer" aria-hidden="true"
                >{t("viewer_header_saving_short")}</span
              >
              <span class="label-live">
                {isSaving
                  ? t("viewer_header_saving_short")
                  : isSaved
                    ? t("viewer_header_saved_short")
                    : t("browse_save")}
              </span>
            </span>
          </button>
        {/if}

        {#if onRemix}
          <button
            type="button"
            class="viewer-action core-action remix-action"
            onclick={() => pressRemix("header")}
            use:composerIntent
            aria-busy={remixOpening}
            aria-label={remixAriaLabel}
            title={remixLabel}
          >
            <i
              class="fas {remixOpening
                ? 'fa-spinner fa-spin'
                : 'fa-pen-to-square'}"
              aria-hidden="true"
            ></i>
            <span class="action-label">{remixLabel}</span>
          </button>
        {/if}
      {/if}

      {#if onPracticeToggle}
        <button
          type="button"
          class="viewer-action core-action practice-action"
          onclick={onPracticeToggle}
          aria-label={t("viewer_ui_practice")}
          title={t("viewer_ui_practice")}
        >
          <i class="fas fa-dumbbell" aria-hidden="true"></i>
          <span class="action-label">{t("viewer_ui_practice")}</span>
        </button>
      {/if}

      {#if !compactChrome && hasContextActions}
        <span class="action-divider" aria-hidden="true"></span>
        <div class="context-actions">
          {#if canToggleMotionVisibility}
            <MotionVisibilityToggle
              onToggleLeft={onMotionToggleLeft}
              onToggleRight={onMotionToggleRight}
            />
          {/if}

          {#if onAddToCollection}
            <button
              type="button"
              class="viewer-action context-action collection-action"
              onclick={onAddToCollection}
              aria-label={t("browse_audit_add_to_collection")}
              title={t("browse_audit_add_to_collection")}
            >
              <i class="fas fa-folder-plus" aria-hidden="true"></i>
            </button>
          {/if}

          {#if hasDirectVisibilityAction}
            <button
              type="button"
              class="viewer-action context-action visibility-action"
              class:published={isPublished}
              onclick={handleVisibilityAction}
              aria-label={isPublished
                ? t("viewer_header_make_private")
                : t("viewer_header_make_public")}
              title={isPublished
                ? t("viewer_header_make_private")
                : t("viewer_header_make_public")}
            >
              <i
                class="fas {isPublished ? 'fa-eye-slash' : 'fa-eye'}"
                aria-hidden="true"
              ></i>
            </button>
          {/if}

          {#if onVideoUpload}
            <button
              type="button"
              class="viewer-action context-action"
              onclick={onVideoUpload}
              aria-label={t("viewer_ui_upload_video")}
              title={t("viewer_ui_upload_video_title")}
            >
              <i class="fas fa-video" aria-hidden="true"></i>
            </button>
          {/if}

          {#if showOpenAppAction && onOpenApp}
            <button
              type="button"
              class="viewer-action context-action open-app-action"
              onclick={onOpenApp}
              aria-label={t("viewer_ui_open_flow_arts_composer")}
              title={t("viewer_ui_open_flow_arts_composer")}
            >
              <i class="fas fa-compass" aria-hidden="true"></i>
            </button>
          {/if}

          {#if onDeleteRequest}
            <button
              type="button"
              class="viewer-action context-action delete-action"
              onclick={onDeleteRequest}
              aria-label={t("viewer_ui_delete_sequence")}
              title={t("action_delete")}
            >
              <i class="fas fa-trash" aria-hidden="true"></i>
            </button>
          {/if}
        </div>
      {/if}

      {#if compactChrome}
        <ViewerOverflowMenu
          variant="header"
          propViewing={showViewingProps ? propViewing : undefined}
          propsSummary={viewingLabel}
          dropDown
          align="left"
          {isFavorite}
          {onFavoriteToggle}
          {isSaved}
          {isSaving}
          {onSave}
          {onAddToCollection}
          onRemix={onRemix && !showCompactRemix
            ? () => onRemix("overflow")
            : undefined}
          {onVideoUpload}
          {isPublished}
          {onPublish}
          {onUnpublish}
          {onDeleteRequest}
          onOpenApp={showOpenAppAction ? onOpenApp : undefined}
          onGuideAction={guideAction?.onSelect}
          guideActionLabel={guideAction?.label}
          motionVisibility={canToggleMotionVisibility
            ? {
                showLeft: ctx.viewerVisibility.leftMotion,
                showRight: ctx.viewerVisibility.rightMotion,
                onToggleLeft: onMotionToggleLeft ?? (() => {}),
                onToggleRight: onMotionToggleRight ?? (() => {}),
              }
            : undefined}
          onOpenChange={onOverflowOpenChange}
        />
      {/if}
    {/if}
  </div>

  <div class="header-word-slot">
    {#snippet wordTrigger(actions: WordActionTrigger)}
      <button
        type="button"
        class="header-word-action"
        class:open={actions.isOpen}
        onclick={actions.onclick}
        oncontextmenu={actions.oncontextmenu}
        onpointerdown={actions.onpointerdown}
        onpointermove={actions.onpointermove}
        onpointerup={actions.onpointerup}
        onpointercancel={actions.onpointercancel}
        onpointerleave={actions.onpointerleave}
        aria-haspopup={isWordTitle ? "menu" : undefined}
        aria-expanded={isWordTitle ? actions.isOpen : undefined}
        aria-label={isWordTitle
          ? t("viewer_header_current_word_actions", {
              word: actions.copyableWord,
            })
          : displayTitle}
        aria-describedby={patternDescription ? patternDescriptionId : undefined}
        title={isWordTitle
          ? t("viewer_header_word_actions_for", { word: actions.copyableWord })
          : displayTitle}
      >
        <span class="word-display">
          {#if isWordTitle}
            <WordHeader
              word={sequence.word}
              visible
              darkMode
              presentation="chrome"
              activeStepNumber={activeWordStepNumber}
              turnGlyphEntries={headerPatterns?.turnGlyphEntries ?? null}
              reversalGlyph={headerPatterns?.reversalGlyph ?? null}
            />
          {:else}
            <!-- A tunnel name sets TKA words against prose ("BBBA × ΩORZ
                 Duo"); TkaLabel draws the words in the alphabet's glyphs. -->
            <span class="word-text">
              <TkaLabel text={displayTitle} darkMode />
            </span>
          {/if}
        </span>
        {#if isWordTitle}
          <i
            class="fas fa-chevron-down word-disclosure"
            class:open={actions.isOpen}
            aria-hidden="true"
          ></i>
        {/if}
      </button>

      {#if patternDescription}
        <span id={patternDescriptionId} class="sr-only"
          >{patternDescription}</span
        >
      {/if}

      {#if actions.copied}
        <div class="word-status" role="status" aria-live="polite">
          {t("viewer_header_copied_word", { word: actions.copyableWord })}
        </div>
      {/if}
    {/snippet}

    {#if ctx.practiceActive}
      <!-- Practice is its own screen; the title says where you are. The word
           is still on the step strip's glyphs below. -->
      <span class="header-practice-title">{t("viewer_ui_practice")}</span>
    {:else if displayTitle}
      <WordActionMenu
        word={isWordTitle ? identityWord : ""}
        enabled={isWordTitle}
        errorContext={{ module: "sequence-viewer" }}
        trigger={wordTrigger}
      />
    {/if}
  </div>

  <div class="header-side header-right" bind:offsetWidth={rightSideWidth}>
    {#if hasAccountEntry && openAppHref}
      <div class="account-entry-slot">
        {#if authState.isFullAccount}
          <a
            class="account-entry-control avatar"
            href={openAppHref}
            aria-label={t("viewer_ui_open_flow_arts_composer")}
            title={t("viewer_ui_open_flow_arts_composer")}
            onclick={onAccountOpenApp
              ? (event) => {
                  event.preventDefault();
                  onAccountOpenApp();
                }
              : undefined}
          >
            <RobustAvatar
              src={authState.user?.photoURL}
              name={authState.user?.displayName ||
                authState.user?.email ||
                t("viewer_header_account")}
              alt=""
              size="sm"
            />
          </a>
        {:else}
          <button
            type="button"
            class="account-entry-control sign-in"
            onclick={onAccountSignIn}
            aria-label={t("viewer_ui_sign_in")}
          >
            <i class="fas fa-user" aria-hidden="true"></i>
            <span>{t("viewer_ui_sign_in")}</span>
          </button>
        {/if}
      </div>
    {/if}

    {#if showViewingProps && !compactChrome}
      <PropViewingControl
        {sequence}
        collectionPropType={ctx.collectionPropType}
        presentation="toolbar"
      />
    {/if}

    {#if exportSettings}
      <button
        type="button"
        class="viewer-action"
        class:accent-active={exportSettings.expanded}
        onclick={exportSettings.onToggle}
        aria-label={exportSettings.expanded
          ? t("viewer_header_hide_export_settings")
          : t("viewer_header_show_export_settings")}
        title={exportSettings.expanded
          ? t("viewer_header_hide_settings")
          : t("viewer_header_show_settings")}
      >
        <i class="fas fa-sliders" aria-hidden="true"></i>
      </button>
    {/if}

    {#if showCompactRemix && onRemix}
      <!-- Full chrome shows Remix with Favorite and Save on the left; a compact
           header folds those into the dots menu. Remix stays out here, labelled,
           as the one visible way to make your own version. -->
      <button
        type="button"
        class="viewer-action remix-action compact-remix"
        class:icon-only={!remixLabelled}
        bind:offsetWidth={remixButtonWidth}
        onclick={() => pressRemix("compact_header")}
        use:composerIntent
        aria-busy={remixOpening}
        aria-label={remixAriaLabel}
        title={remixAriaLabel}
        transition:growFade={{ axis: "x", duration: DURATION.emphasis }}
      >
        <i
          class="fas {remixOpening
            ? 'fa-spinner fa-spin'
            : 'fa-pen-to-square'}"
          aria-hidden="true"
        ></i>
        {#if remixLabelled}
          <span class="remix-label">{remixLabel}</span>
        {/if}
        <span
          class="remix-sizer"
          aria-hidden="true"
          bind:offsetWidth={remixLabelledWidth}
        >
          <i class="fas fa-pen-to-square"></i>
          <span class="remix-label">{remixLabel}</span>
        </span>
      </button>
    {/if}

    {#if !embedded}
      <!-- Share sits here on every pane, always. It is the one door out of the
           viewer: card, video, link, download, Instagram, Facebook all live
           behind it. Austen (2026-08-11): "Let's keep Share in one consistent
           place in the header always, we don't need it in two places." -->
      <div class="share-slot">
        <ShareActionMenu
          bind:open={shareMenuOpen}
          actions={shareActions}
          triggerLabel={labelledChrome ? t("viewer_share") : undefined}
          useMobileSheet={isMobile}
          disabled={!ctx.hasSequence}
          ariaLabel={t("browse_share_sequence")}
          sheetTitle={t("browse_share_sequence")}
          tooltip={t("browse_share_sequence")}
          testId="viewer-share-button"
          idBase="viewer-share"
          menuSide="bottom"
          containDesktopMenu={true}
          statusMessage={shareStatusMessage}
          onDirectOpen={() => onShareActionSelect("share-sequence")}
          pressed={sharePanelOpen}
          onActionSelect={onShareActionSelect}
        />
      </div>

      {#if !navigation}
        <button
          type="button"
          class="viewer-action close-action"
          data-escape-shortcut={!sharePanelOpen || undefined}
          data-escape-shortcut-label={t("viewer_sequence_viewer")}
          data-ghost="safe"
          data-ghost-kind="close-overlay"
          data-ghost-label={t("viewer_ui_close_viewer")}
          onclick={onClose}
          aria-label={t("viewer_ui_close_viewer")}
          title={t("viewer_ui_close_viewer")}
        >
          <i class="fas fa-times" aria-hidden="true"></i>
        </button>
      {/if}
    {/if}
  </div>
</header>

<style>
  .viewer-header {
    position: relative;
    z-index: 20;
    display: grid;
    /* Keep the word centered while space permits; buttons must never spill
       into its track when a phone or embedded viewer has less room. */
    grid-template-columns: minmax(max-content, 1fr) minmax(0, auto) minmax(
        max-content,
        1fr
      );
    align-items: center;
    gap: 8px;
    min-height: var(--min-touch-target, 44px);
    padding: calc(var(--safe-top) + 4px) 12px 4px;
    border-bottom: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    background: var(--theme-panel-bg, rgba(8, 10, 16, 0.96));
    flex: 0 0 auto;
  }

  .viewer-header[data-hidden="true"] {
    display: none;
  }

  .header-side {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  .header-left {
    justify-self: start;
  }

  .header-right {
    justify-self: end;
  }

  .viewer-action,
  .account-entry-control {
    box-sizing: border-box;
    display: inline-flex;
    width: var(--min-touch-target, 44px);
    min-width: var(--min-touch-target, 44px);
    height: var(--min-touch-target, 44px);
    align-items: center;
    justify-content: center;
    gap: 0;
    padding: 0;
    border: 1px solid var(--theme-stroke, rgba(255, 255, 255, 0.12));
    border-radius: 10px;
    background:
      linear-gradient(
        180deg,
        color-mix(in srgb, var(--theme-text, #ffffff) 5%, transparent),
        transparent 72%
      ),
      var(--theme-card-bg, rgba(255, 255, 255, 0.05));
    color: var(--theme-text-secondary, rgba(255, 255, 255, 0.72));
    cursor: pointer;
    font-size: var(--font-size-min, 14px);
    font-weight: 700;
    text-decoration: none;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard),
      color var(--duration-fast) var(--ease-standard),
      box-shadow var(--duration-fast) var(--ease-standard),
      transform var(--duration-fast) var(--ease-standard);
  }

  .viewer-header.labelled
    .viewer-action:not(.close-action):not(.navigation-action):not(
      .context-action
    ) {
    width: auto;
    padding-inline: 12px;
    gap: 8px;
  }

  .viewer-action:hover:not(:disabled),
  .account-entry-control:hover {
    border-color: var(--theme-stroke-strong, rgba(255, 255, 255, 0.24));
    background: var(--theme-card-hover-bg, rgba(255, 255, 255, 0.1));
    color: var(--theme-text, #ffffff);
    transform: translateY(-1px);
  }

  .viewer-action:active:not(:disabled),
  .account-entry-control:active {
    transform: translateY(0) scale(0.96);
  }

  .viewer-action:focus-visible,
  .account-entry-control:focus-visible,
  .header-word-action:focus-visible {
    outline: 2px solid var(--theme-accent, #8b5cf6);
    outline-offset: 2px;
  }

  .viewer-action:disabled {
    cursor: default;
    opacity: 0.72;
  }

  .action-label {
    display: none;
  }

  .viewer-header.labelled .action-label {
    display: inline-grid;
  }

  .stable-label,
  .label-sizer,
  .label-live {
    grid-area: 1 / 1;
  }

  .label-sizer {
    visibility: hidden;
  }

  .context-actions {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .favorite-active {
    border-color: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 45%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 14%,
      transparent
    );
    color: var(--semantic-error, #ef4444);
  }

  .saved,
  .published {
    border-color: color-mix(
      in srgb,
      var(--semantic-success, #22c55e) 44%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--semantic-success, #22c55e) 13%,
      transparent
    );
    color: var(--semantic-success, #22c55e);
  }

  .saving {
    border-color: color-mix(
      in srgb,
      var(--semantic-info, #38bdf8) 52%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--semantic-info, #38bdf8) 12%,
      transparent
    );
    color: var(--semantic-info, #38bdf8);
  }

  .accent-active {
    border-color: color-mix(
      in srgb,
      var(--theme-accent, #8b5cf6) 48%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b5cf6) 16%,
      transparent
    );
    color: var(--theme-accent, #a78bfa);
  }

  /* The compact header's Remix: an icon box the size of its neighbours, then
     the label. Tinted with the accent so it reads as the second thing to press
     after Share, without competing with Share's fill. */
  .compact-remix,
  .remix-sizer {
    gap: 6px;
    padding-inline: 10px;
  }

  .compact-remix {
    position: relative;
    width: auto;
    /* The width sets the touch target; a floor would stop growFade at 44px. */
    min-width: 0;
    border-color: color-mix(
      in srgb,
      var(--theme-accent, #8b5cf6) 55%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b5cf6) 18%,
      var(--theme-card-bg, rgba(255, 255, 255, 0.05))
    );
    color: var(--theme-text, #ffffff);
  }

  .compact-remix.icon-only {
    width: var(--min-touch-target, 44px);
    padding: 0;
  }

  .compact-remix:hover:not(:disabled) {
    border-color: color-mix(
      in srgb,
      var(--theme-accent, #8b5cf6) 75%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--theme-accent, #8b5cf6) 30%,
      var(--theme-card-bg, rgba(255, 255, 255, 0.05))
    );
  }

  .remix-label {
    white-space: nowrap;
  }

  /* The labelled button's contents, measured while the label is hidden so
     the header can tell when it fits again. Out of flow and never seen. */
  .remix-sizer {
    position: absolute;
    top: 0;
    inset-inline-end: 0;
    display: inline-flex;
    align-items: center;
    height: 100%;
    visibility: hidden;
    pointer-events: none;
  }

  .practice-exit {
    border-color: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 65%,
      transparent
    );
    background: var(--semantic-error, #ef4444);
    color: #ffffff;
  }

  .close-action:hover {
    border-color: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 55%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 16%,
      transparent
    );
    color: var(--semantic-error, #f87171);
  }

  .delete-action:hover {
    border-color: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 55%,
      transparent
    );
    background: color-mix(
      in srgb,
      var(--semantic-error, #ef4444) 16%,
      transparent
    );
    color: var(--semantic-error, #f87171);
  }

  .action-divider {
    width: 1px;
    height: 24px;
    margin-inline: 2px;
    background: var(--theme-stroke, rgba(255, 255, 255, 0.12));
    flex: 0 0 auto;
  }

  .header-word-slot {
    position: relative;
    min-width: 0;
    max-width: 100%;
    width: clamp(80px, 19vw, 260px);
    justify-self: center;
  }

  .header-practice-title {
    display: flex;
    min-height: var(--min-touch-target, 44px);
    align-items: center;
    justify-content: center;
    margin: 0;
    overflow: hidden;
    color: var(--theme-text, #ffffff);
    font-size: var(--font-size-base, 1rem);
    font-weight: 700;
    letter-spacing: 0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .header-word-action {
    display: flex;
    width: 100%;
    min-height: var(--min-touch-target, 44px);
    align-items: center;
    justify-content: center;
    gap: 7px;
    padding: 3px 10px;
    border: 1px solid transparent;
    border-radius: 10px;
    background: transparent;
    color: var(--theme-text, #ffffff);
    cursor: pointer;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .header-word-action:hover,
  .header-word-action.open {
    border-color: var(--theme-stroke, rgba(255, 255, 255, 0.12));
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.06));
  }

  .word-display {
    display: block;
    width: calc(100% - 18px);
    min-width: 0;
    height: 28px;
    overflow: hidden;
    flex: 1 1 auto;
  }

  .word-text {
    display: block;
    overflow: hidden;
    font-family: Georgia, serif;
    font-size: var(--font-size-lg, 18px);
    font-weight: 650;
    line-height: 28px;
    text-overflow: ellipsis;
    white-space: nowrap;
    /* safe: a name wider than the slot keeps its start and clips the tail. */
    --tka-label-justify: safe center;
  }

  .word-disclosure {
    flex: 0 0 auto;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.55));
    font-size: 10px;
    transition: transform var(--duration-fast) var(--ease-standard);
  }

  .word-disclosure.open {
    transform: rotate(180deg);
  }

  .word-status {
    position: absolute;
    top: calc(100% + 7px);
    left: 50%;
    z-index: var(--z-dropdown, 1000);
    transform: translateX(-50%);
    padding: 7px 11px;
    border-radius: 8px;
    background: var(--semantic-success, #22c55e);
    color: #06140b;
    font-size: var(--font-size-compact, 12px);
    font-weight: 800;
    white-space: nowrap;
  }

  .account-entry-slot {
    display: flex;
    width: 5.5rem;
    height: var(--min-touch-target, 44px);
    align-items: center;
    justify-content: flex-end;
    flex: 0 0 5.5rem;
  }

  .account-entry-control.sign-in {
    width: 100%;
    gap: 7px;
    padding-inline: 10px;
  }

  .account-entry-control.avatar {
    width: var(--min-touch-target, 44px);
    border-color: transparent;
    border-radius: 50%;
    background: transparent;
  }

  .share-slot {
    display: flex;
    --share-trigger-size: var(--min-touch-target, 44px);
    --share-trigger-width: var(--min-touch-target, 44px);
    --share-trigger-radius: 10px;
    --share-trigger-gap: 0;
    --share-trigger-padding-inline: 0;
    --share-trigger-label-display: none;
  }

  .viewer-header.labelled .share-slot {
    --share-trigger-width: auto;
    --share-trigger-gap: 8px;
    --share-trigger-padding-inline: 14px;
    --share-trigger-label-display: inline;
  }

  @media (max-width: 599px) {
    .viewer-header {
      gap: 4px;
      padding-inline: 8px;
    }

    .account-entry-slot {
      width: var(--min-touch-target, 44px);
      flex-basis: var(--min-touch-target, 44px);
    }

    .account-entry-control.sign-in {
      width: var(--min-touch-target, 44px);
      padding: 0;
    }

    .account-entry-control.sign-in span {
      display: none;
    }

    .header-word-slot {
      width: clamp(72px, 22vw, 112px);
    }

    .viewer-header:not(.with-navigation) .header-word-slot {
      width: clamp(72px, calc(100vw - 292px), 132px);
    }

    /* Embedded viewers do not render account/share/close actions on the right.
       Spend that genuinely free space on the sequence identity instead of
       applying the full-header reservation and shrinking a normal word to a
       five-pixel glyph size. */
    .viewer-header.word-roomy .header-word-slot {
      width: clamp(136px, 40vw, 156px);
    }
  }

  @media (max-width: 420px) {
    .header-word-slot {
      width: 72px;
    }

    /* 72px is all a phone header has left. The button's own padding and the
       chevron's gap took 37px of it, which drew a four-letter name at 8px.
       Give the letters that room; the slot's hover outline still frames them. */
    .header-word-action {
      gap: 2px;
      padding-inline: 2px;
    }

    .word-display {
      width: calc(100% - 12px);
    }
  }

  @media (prefers-reduced-motion: reduce) {
    .viewer-action,
    .account-entry-control,
    .header-word-action,
    .word-disclosure {
      transition: none;
    }
  }

  @media (forced-colors: active) {
    .viewer-action,
    .account-entry-control,
    .header-word-action {
      border: 2px solid ButtonText;
      background: Canvas;
      color: ButtonText;
    }
  }
</style>
