<!--
ChoreoCardThumbnail.svelte

Ultra-minimal card component for the Browse grid.
Interactive hosts can open the sequence detail viewer. Read-only hosts render
the card as static artwork.

Uses PropAwareThumbnail for cloud-cached rendering:
- First user to view a prop type renders it locally
- Rendered image is uploaded to Firebase Storage
- All subsequent users get instant loading from cloud

Variation support:
- When a sequence has variations (same word, different authors/props/turns),
  a pill shows "1/3" etc. at the bottom
- Tapping the pill cycles through variations with crossfade

-->
<script lang="ts">
  import { resolveViewingProps } from "#lib/shared/foundation/services/prop-viewing.js";
  import { getSettings } from "#lib/shared/application/state/app-state.svelte.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import type { PropType } from "#lib/shared/pictograph/prop/domain/enums/prop-type.js";
  import ContextMenu from "#lib/shared/components/context-menu/ContextMenu.svelte";
  import type {
    ContextMenuEntry,
    ContextMenuState,
  } from "#lib/shared/components/context-menu/context-menu-types.js";
  import { buildCardMenuSection } from "#lib/shared/choreo-card/services/card-menu-section.js";
  import { featureFlagService } from "#lib/shared/auth/services/post-hog-feature-flag-service.svelte.js";
  import { toast } from "#lib/shared/toast/state/toast-state.svelte.js";
  import { onDestroy, tick, untrack } from "svelte";
  import SheetMorphOverlay from "./SheetMorphOverlay.svelte";
  import {
    computeSheetRegionMap,
    type SheetRegionMap,
  } from "#lib/shared/browse/services/sheet-region-map.js";
  import { galleryStepCount } from "#lib/shared/browse/services/gallery-render-input.js";
  import { getImageCompositionManager } from "#lib/shared/share/state/image-composition-state.svelte.js";
  import { claimViewTransitionName } from "#lib/shared/transitions/view-transition-name-registry.js";
  import { ignoreViewTransitionSkip } from "#lib/shared/transitions/named-route-morph-state.svelte.js";
  import PropAwareThumbnail from "#lib/shared/browse/components/PropAwareThumbnail.svelte";
  import VariationPill from "./VariationPill.svelte";
  import { createVariationSwapTracker } from "#lib/shared/browse/services/variation-swap-timing.js";
  import { nextVariationToPrepare } from "#lib/shared/browse/services/variation-prepare-ahead.js";
  import { trackBrowseVariationSwap } from "#lib/shared/analytics/browse-events.js";
  import PreviewPlayChip from "./PreviewPlayChip.svelte";
  import SyncStatusBadge from "./SyncStatusBadge.svelte";
  import type { authState as AuthStateModule } from "#lib/shared/auth/state/auth-state.svelte.js";
  import { notifyLibraryMutated } from "#lib/shared/library/library-events.js";
  import ConfirmDialog from "#lib/shared/foundation/ui/ConfirmDialog.svelte";
  import { cardHoverPreview } from "#lib/shared/browse/state/card-hover-preview-state.svelte.js";
  import {
    HOVER_PLAY_DWELL_MS,
    hoverPlayAction,
    shouldArmHoverPlay,
  } from "#lib/shared/browse/services/hover-play-intent.js";
  import { userPreviewState } from "#lib/shared/debug/state/user-preview-state.svelte.js";
  import { t, tDynamic } from "#lib/shared/i18n/i18n.svelte.js";

  let thumbnailRef = $state<ReturnType<typeof PropAwareThumbnail> | null>(null);

  // Cache for on-demand LOOP detection results (keyed by sequence ID)
  const {
    sequence,
    variations = [],
    onPrimaryAction,
    onHover,
    selected = false,
    collectionPropType = null,
    leftPropType = undefined,
    rightPropType = undefined,
    catDogModeEnabled = false,
    lightMode = false,
    eager = false,
    handPathMode = false,
    showLeftMotion = true,
    showRightMotion = true,
    addWord,
    addDifficultyLevel,
    shareRender = true,
    collectionContext,
    selectedIds,
    selectionMode = false,
    onSelectionStart,
    onSelectionToggle,
    showLength = false,
  }: {
    sequence: SequenceData;
    variations?: SequenceData[];
    onPrimaryAction?: (sequence: SequenceData) => void;
    /** Fires on pointer enter (debounced 150ms) for cache pre-warming */
    onHover?: (sequence: SequenceData) => void;
    selected?: boolean;
    collectionPropType?: PropType | null;
    leftPropType?: PropType;
    rightPropType?: PropType;
    catDogModeEnabled?: boolean;
    lightMode?: boolean;
    /** Skip lazy loading - load thumbnails immediately (use in modals/pickers) */
    eager?: boolean;
    handPathMode?: boolean;
    /** Show blue motion (prop + arrow) in thumbnail. Default: true */
    showLeftMotion?: boolean;
    /** Show red motion (prop + arrow) in thumbnail. Default: true */
    showRightMotion?: boolean;
    addWord?: boolean;
    addDifficultyLevel?: boolean;
    /** Upload a fresh render to the shared thumbnail cache. Pass false on a
     * public page that must not sign a visitor in (see ThumbnailRequest). */
    shareRender?: boolean;
    /**
     * Set when this card renders inside one of the viewer's own collections
     * (Browse > Collections detail). Adds a "Remove from this collection"
     * menu entry. Unlike "Add to collection…" this is NOT gated on owning the
     * sequence — a collection can hold other people's public sequences, and
     * taking one out of YOUR folder is always allowed.
     */
    collectionContext?: {
      id: string;
      name: string;
      onRemove: (sequenceId: string) => void;
    };
    /** Picker hosts: ids currently selected. Checked against the DISPLAYED
     * variation (the pill cycles it), not the base card — taps act on the
     * displayed sequence, so the outline must follow it. Overrides `selected`. */
    selectedIds?: ReadonlySet<string>;
    /** Personal-library batch selection. A touch/pen long-press enters the
     * mode; once active, normal taps toggle the displayed variation. */
    selectionMode?: boolean;
    onSelectionStart?: (sequence: SequenceData) => void;
    onSelectionToggle?: (sequence: SequenceData) => void;
    /** Show the step count in the card's info corner ("8 steps"). Grids
     * whose sections already name the length leave it off. */
    showLength?: boolean;
  } = $props();

  // Track which variation is currently displayed.
  // Initialized to this card's own position in the variations array so each card
  // starts by showing its own base sequence (prevents duplicate view-transition-names).
  let currentVariationIndex = $state(0);

  // The sequence currently being shown (either the original or a variation)
  // Always fallback to the base sequence to guarantee non-undefined
  const displayedSequence: SequenceData = $derived.by(() => {
    if (variations.length > 1) {
      const variation = variations[currentVariationIndex];
      return variation ?? sequence;
    }
    return sequence;
  });
  const stepCount = $derived(
    displayedSequence.sequenceLength ?? displayedSequence.steps?.length ?? 0
  );
  const previewReadOnly = $derived(userPreviewState.isActive);

  // Total count for the pill
  const variationCount = $derived(
    variations.length > 1 ? variations.length : 0
  );

  // One timing event per tap on the pill (tap to the new picture loading).
  const swapTracker = createVariationSwapTracker(trackBrowseVariationSwap);
  // Preparing the next variation starts only after a first tap on this card,
  // and only while the shown variation's picture is in place.
  let hasTappedPill = $state(false);
  let pictureShown = $state(false);

  const prepareIndex = $derived(
    nextVariationToPrepare({
      variationCount: variations.length,
      currentIndex: currentVariationIndex,
      hasTapped: hasTappedPill,
      pictureShown,
    })
  );
  const prepareNext = $derived.by(() => {
    if (prepareIndex === null) return null;
    const next = variations[prepareIndex];
    if (!next) return null;
    const config = resolveViewingProps(
      getSettings(),
      next,
      collectionPropType
    ).config;
    return {
      sequence: next,
      leftPropType: config.leftPropType,
      rightPropType: config.rightPropType,
      catDogModeEnabled: config.catDogMode,
    };
  });

  // Cycle to next variation
  function handleCycleVariation() {
    if (variations.length <= 1) return;
    const wasPlaying = previewActive;
    swapTracker.tap({
      variationCount: variations.length,
      prepared: thumbnailRef?.isNextPrepared() ?? false,
    });
    // This picture was asked for by the visitor: it goes to the front.
    thumbnailRef?.markNextRequestVisitorAsked();
    hasTappedPill = true;
    pictureShown = false;
    currentVariationIndex = (currentVariationIndex + 1) % variations.length;
    // Keep playing across the swap. The preview is keyed by sequence id, so
    // without this the new variation reads as a different card and the
    // animation stops the moment you go looking for another version.
    if (wasPlaying) cardHoverPreview.request(displayedSequence);
  }

  function handlePrimaryAction(event: MouseEvent) {
    if (longPressFired) {
      event.preventDefault();
      longPressFired = false;
      if (clickSuppressionTimer !== null) {
        clearTimeout(clickSuppressionTimer);
        clickSuppressionTimer = null;
      }
      return;
    }

    if (selectionMode && onSelectionToggle) {
      onSelectionToggle(displayedSequence);
      return;
    }

    // Desktop parity with photo galleries: a modified click can start a
    // selection without asking users to hold down a mouse button.
    if (
      onSelectionStart &&
      (event.shiftKey || event.ctrlKey || event.metaKey)
    ) {
      onSelectionStart(displayedSequence);
      return;
    }

    // Opened before the swapped picture showed: the swap ends as "left".
    swapTracker.left();
    onPrimaryAction?.(displayedSequence);
  }

  const LONG_PRESS_MS = 500;
  const LONG_PRESS_MOVE_TOLERANCE_SQ = 100;
  let longPressTimer: ReturnType<typeof setTimeout> | null = null;
  let clickSuppressionTimer: ReturnType<typeof setTimeout> | null = null;
  let longPressOrigin: { x: number; y: number } | null = null;
  let longPressFired = false;
  let isLongPressing = $state(false);
  let lastPointerType: string | undefined;

  function cancelSelectionLongPress(): void {
    if (longPressTimer !== null) {
      clearTimeout(longPressTimer);
      longPressTimer = null;
    }
    longPressOrigin = null;
    isLongPressing = false;
  }

  function handleSelectionPointerDown(event: PointerEvent): void {
    lastPointerType = event.pointerType;
    if (
      !onSelectionStart ||
      selectionMode ||
      event.button !== 0 ||
      event.pointerType === "mouse"
    ) {
      return;
    }

    // Only a hold on the card's own button counts. The chips are siblings of
    // it now, so this guard is belt and braces against a control nested here
    // again later.
    const target = event.target;
    if (
      target instanceof Element &&
      target.closest("button") !== event.currentTarget
    ) {
      return;
    }

    cancelSelectionLongPress();
    longPressFired = false;
    longPressOrigin = { x: event.clientX, y: event.clientY };
    isLongPressing = true;
    longPressTimer = setTimeout(() => {
      longPressTimer = null;
      longPressOrigin = null;
      isLongPressing = false;
      longPressFired = true;
      onSelectionStart(displayedSequence);

      // Some mobile browsers suppress the compatibility click after a hold.
      // Expire the guard so the next deliberate tap is never swallowed.
      clickSuppressionTimer = setTimeout(() => {
        longPressFired = false;
        clickSuppressionTimer = null;
      }, 800);
    }, LONG_PRESS_MS);
  }

  function handleSelectionPointerMove(event: PointerEvent): void {
    if (!longPressOrigin) return;
    const dx = event.clientX - longPressOrigin.x;
    const dy = event.clientY - longPressOrigin.y;
    if (dx * dx + dy * dy > LONG_PRESS_MOVE_TOLERANCE_SQ) {
      cancelSelectionLongPress();
    }
  }

  // Debounced hover handler - avoids pre-warming during fast scroll-past
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;

  // Two ways to start the animated preview. A mouse resting on the card for a
  // moment plays it and leaving stops it, so a desktop reader can sweep a row
  // and watch each one move. The ▶ chip is the deliberate control: it is how
  // touch starts a preview (a finger hovers nothing) and how anyone stops one
  // without moving away. Only one card animates at a time either way; see
  // card-hover-preview-state. Hover also keeps its older job of warming the
  // sequence cache, so the data is hydrated by the time the dwell fires.
  const previewActive = $derived(
    cardHoverPreview.isActive(displayedSequence.id)
  );

  // What the mouse wants right now: true after the dwell, false after the
  // pointer leaves, null once the reader pressed the chip and took over.
  let hoverWants = $state<boolean | null>(null);
  let hoverDwellTimer: ReturnType<typeof setTimeout> | null = null;

  // Hover previews skip the chip's view-transition morph. A morph snapshots
  // the whole page, which is too much to pay every time a pointer settles on
  // a card; the layer's own dissolve is enough for something that happens in
  // passing. Runs again after any chip morph settles, so a pointer that left
  // mid-morph still stops the player.
  function reconcileHoverPlay(): void {
    const action = hoverPlayAction({
      wants: hoverWants,
      active: previewActive,
      inFlight: toggleInFlight,
    });
    if (action === "play") {
      morphDriven = false;
      cardHoverPreview.request(displayedSequence);
    } else if (action === "stop") {
      cardHoverPreview.dismiss(displayedSequence.id);
    }
  }

  function cancelHoverDwell(): void {
    if (hoverDwellTimer !== null) {
      clearTimeout(hoverDwellTimer);
      hoverDwellTimer = null;
    }
  }

  // The static thumbnail is one baked <img>, so its header/grid/cells can't
  // carry view-transition-names directly. SheetMorphOverlay sprite-crops the
  // same image into named regions for the frames around the transition, and
  // the preview layer carries the matching names — the browser interpolates
  // between the card's own pixels and the live player. When any precondition
  // fails (no VT support, reduced motion, image not loaded, no steps data),
  // the layer's original dissolve runs instead.
  let thumbnailContainerEl = $state<HTMLDivElement | null>(null);
  let morphStaging = $state(false);
  let morphRegions = $state<SheetRegionMap | null>(null);
  let morphSrc = $state("");
  let morphBox = $state({ w: 0, h: 0 });
  /** True while the morph owns the play/stop animation — collapses the
   * preview layer's own dissolve so only one system moves things. */
  let morphDriven = $state(false);
  let previewReadyResolve: (() => void) | null = null;

  // Where the baked sheet's header band sits, as a height fraction of the
  // card. The preview layer renders its live header in exactly this band so
  // the word never moves across the play/stop toggle. Cards whose steps
  // aren't hydrated (Community entries) get a step-count shim — the layout
  // math only needs the count.
  const sheetHeaderFrac = $derived.by(() => {
    const seq = displayedSequence;
    try {
      const layout =
        getImageCompositionManager().getStartPlacementLayoutForStepCount(
          galleryStepCount(seq)
        );
      const source = seq.steps?.length
        ? seq
        : ({
            ...seq,
            steps: Array.from({ length: galleryStepCount(seq) }, () => ({})),
          } as unknown as SequenceData);
      return computeSheetRegionMap(source, layout).header?.h ?? 0;
    } catch {
      return 0;
    }
  });

  function morphCapable(): boolean {
    return (
      typeof document !== "undefined" &&
      "startViewTransition" in document &&
      !window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  /** Compute crop geometry + grab the displayed raster. False → fall back. */
  function prepareMorph(): boolean {
    const el = thumbnailContainerEl;
    const img = el?.querySelector("img");
    const seq = displayedSequence;
    if (!el || !img || !img.currentSrc || !img.complete || !seq.steps?.length) {
      return false;
    }
    try {
      const layout =
        getImageCompositionManager().getStartPlacementLayoutForStepCount(
          galleryStepCount(seq)
        );
      morphRegions = computeSheetRegionMap(seq, layout);
    } catch {
      return false;
    }
    morphSrc = img.currentSrc;
    morphBox = { w: el.clientWidth, h: el.clientHeight };
    return true;
  }

  const nextFrame = () =>
    new Promise<void>((r) => requestAnimationFrame(() => r()));
  const delay = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

  /** Serializes toggles: a click during an in-flight morph is dropped rather
   * than letting two startViewTransition orchestrations interleave and clobber
   * each other's staging state (browser would skip one anyway). */
  let toggleInFlight = false;

  /** The chip: the reader took over, so hover stops steering until the
   * pointer next leaves or re-enters the card. */
  function handleChipToggle(): void {
    hoverWants = null;
    void togglePreview();
  }

  async function togglePreview(): Promise<void> {
    if (toggleInFlight) return;
    const seq = displayedSequence;
    if (!morphCapable() || !prepareMorph()) {
      morphDriven = false;
      if (previewActive) cardHoverPreview.dismiss(seq.id);
      else cardHoverPreview.request(seq);
      return;
    }
    toggleInFlight = true;
    try {
      await runMorphToggle(seq);
    } finally {
      toggleInFlight = false;
      morphStaging = false;
      previewReadyResolve = null;
      reconcileHoverPlay();
    }
  }

  async function runMorphToggle(seq: SequenceData): Promise<void> {
    morphDriven = true;
    if (previewActive) {
      // Stop: old state = live preview, new state = static card + crops. The
      // crops mount inside the same mutation so the player shrinks back into
      // the exact sheet regions it grew from.
      const vt = document.startViewTransition(async () => {
        morphStaging = true;
        cardHoverPreview.dismiss(seq.id);
        await tick();
      });
      ignoreViewTransitionSkip(vt);
      try {
        await vt.finished;
      } catch {
        /* skipped transitions still applied the DOM change */
      }
    } else {
      // Play: the crops must be PAINTED before the old-state capture, so they
      // mount a frame ahead of the transition.
      morphStaging = true;
      await tick();
      await nextFrame();
      const ready = new Promise<void>((r) => (previewReadyResolve = r));
      const vt = document.startViewTransition(async () => {
        morphStaging = false;
        cardHoverPreview.request(seq);
        // The preview hydrates motion data async; capture the new state only
        // once a playable frame exists. The race keeps a stalled load from
        // freezing the page — the VT degrades to a quick fade.
        await Promise.race([ready, delay(1500)]);
        await tick();
      });
      ignoreViewTransitionSkip(vt);
      try {
        await vt.finished;
      } catch {
        /* skipped */
      }
    }
  }

  function handlePointerEnter(event: PointerEvent) {
    if (onHover) {
      hoverTimer = setTimeout(() => {
        onHover(displayedSequence);
        hoverTimer = null;
      }, 150);
    }

    const reducedMotion =
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (
      !isInteractive ||
      !shouldArmHoverPlay({
        pointerType: event.pointerType,
        reducedMotion,
        selectionMode,
      })
    ) {
      return;
    }
    cancelHoverDwell();
    hoverDwellTimer = setTimeout(() => {
      hoverDwellTimer = null;
      hoverWants = true;
      reconcileHoverPlay();
    }, HOVER_PLAY_DWELL_MS);
  }

  function handlePointerLeave(event: PointerEvent) {
    if (hoverTimer !== null) {
      clearTimeout(hoverTimer);
      hoverTimer = null;
    }
    cancelSelectionLongPress();
    cancelHoverDwell();
    // A mouse leaving always stops the card, even one the chip started: the
    // reader walked away from it. Touch leaves are synthetic and ignored.
    if (event.pointerType === "mouse") {
      hoverWants = false;
      reconcileHoverPlay();
    }
  }

  // Reset to this card's own position ONLY when the base sequence identity changes
  // (e.g. the grid reuses this component for a different sequence).
  // variations access is untracked so that array reference changes (from parent
  // re-renders, virtualizer updates, etc.) don't reset the user's cycling.
  $effect(() => {
    const id = sequence.id;
    untrack(() => {
      // A recycled card is a different card: close any swap still timing.
      swapTracker.left();
      hasTappedPill = false;
      pictureShown = false;
      if (variations.length > 1) {
        const ownIndex = variations.findIndex((v) => v.id === id);
        currentVariationIndex = ownIndex >= 0 ? ownIndex : 0;
      } else {
        currentVariationIndex = 0;
      }
    });
  });

  let contextMenuState: ContextMenuState = $state({ open: false });

  let removeConfirmOpen = $state(false);
  let removeTarget = $state<SequenceData | null>(null);

  // The collections picker is hosted at app level (CollectionPickerHost), not
  // here: unticking the collection being browsed unmounts this very card, and a
  // sheet owned by the card would vanish with it. See collection-picker-state.

  async function performRemove() {
    if (previewReadOnly) {
      removeConfirmOpen = false;
      removeTarget = null;
      return;
    }
    const seq = removeTarget;
    if (!seq) return;
    const myUid = authApi?.user?.uid;
    const isOwner = !!myUid && seq.ownerId === myUid;
    const isPersonalLibrary = !!onSelectionStart;
    try {
      if (isOwner || isPersonalLibrary) {
        const { getLibraryRepository } =
          await import("#lib/shared/library/get-library-repository.js");
        await getLibraryRepository().deleteSequence(seq.id);
      } else {
        const { adminDeleteSequence } =
          await import("#lib/shared/library/services/admin-sequence-actions.js");
        const res = await adminDeleteSequence(seq.ownerId ?? "", seq.id);
        // The callable resolves even when it deleted nothing; treat that as a
        // failure so we don't show success + drop the card for a no-op delete.
        if (!res.deleted) throw new Error("Admin delete reported no deletion");
      }
      // Drives the browse engine's onLibraryMutated listener: removes the card
      // from the reactive grid state and the loader cache immediately.
      notifyLibraryMutated(seq.id);
      toast.success(t("browse_audit_deleted_one"));
    } catch (err) {
      console.error("Permanent delete failed:", err);
      toast.error(t("browse_audit_delete_failed_one"));
    } finally {
      removeConfirmOpen = false;
      removeTarget = null;
    }
  }

  function handleSendTo() {
    const seq = displayedSequence;
    closeContextMenu();
    void Promise.all([
      import("#lib/shared/inbox/state/send-sequence-state.svelte.js"),
      import("#lib/shared/share/get-sharer.js"),
    ]).then(([{ openSendSequenceSheetWithCard }, { getSharer }]) =>
      openSendSequenceSheetWithCard(seq, (target) =>
        getSharer().getCardImageBlob(target, { darkMode: true })
      )
    );
  }

  const contextMenuItems: ContextMenuEntry[] = $derived.by(() => {
    const seq = displayedSequence;
    // Canonical card section (Re-render, Send to, admin image actions). No
    // pictograph section here: thumbnails are static cached images that don't
    // re-render on visibility toggles.
    const items: ContextMenuEntry[] = buildCardMenuSection({
      sequenceForLibrarySave: seq,
      onRerender: previewReadOnly
        ? undefined
        : () => {
            closeContextMenu();
            thumbnailRef?.forceRerender();
          },
      onSendTo: handleSendTo,
      isAdmin: featureFlagService.isAdmin,
      sequenceForImageActions: seq,
    });

    const myUid = authApi?.user?.uid;
    const isOwner = !!myUid && seq.ownerId === myUid;
    const isPersonalLibrary = !!onSelectionStart;
    // Owner-only: filing into a collection is filing YOUR sequence into YOUR
    // collection. Admins viewing someone else's card don't get this (that would
    // reference a foreign sequence id — out of scope until save-to-library-first).
    if (!previewReadOnly && (isOwner || isPersonalLibrary)) {
      items.push({ type: "separator" } as ContextMenuEntry, {
        id: "add-to-collection",
        label: "Collections…",
        icon: "fa-folder-plus",
        action() {
          closeContextMenu();
          void import("#lib/features/library/state/collection-picker-state.svelte.js").then(
            ({ openCollectionPicker }) =>
              openCollectionPicker({
                sequenceId: seq.id,
                sequenceLabel: seq.name,
                currentCollectionId: collectionContext?.id ?? null,
              })
          );
        },
      });
    }
    if (!previewReadOnly && collectionContext) {
      const ctx = collectionContext;
      items.push({ type: "separator" } as ContextMenuEntry, {
        id: "remove-from-collection",
        label: `Remove from "${ctx.name}"`,
        icon: "fa-folder-minus",
        action() {
          closeContextMenu();
          ctx.onRemove(seq.id);
        },
      });
    }
    if (
      !previewReadOnly &&
      (isOwner || isPersonalLibrary || featureFlagService.isAdmin)
    ) {
      items.push({ type: "separator" } as ContextMenuEntry, {
        id: "remove-from-library",
        label: t("browse_audit_delete_permanently"),
        icon: "fa-trash",
        danger: true,
        action() {
          closeContextMenu();
          removeTarget = seq;
          removeConfirmOpen = true;
        },
      });
    }
    return items;
  });

  // Auth only decides the owner actions in the context menu, and those actions
  // (send, collections, delete) load when chosen. Static imports pulled the
  // whole Firebase SDK onto public pages that show these cards (the /composer
  // gallery) before anyone asked for an account, so auth loads with the first
  // menu. Wherever a visitor can be signed in, the app or the site header has
  // loaded it already and this resolves at once.
  let authApi = $state<typeof AuthStateModule | null>(null);
  function loadAuthForMenu(): void {
    if (authApi) return;
    import("#lib/shared/auth/state/auth-state.svelte.js")
      .then((module) => (authApi = module.authState))
      .catch((error) =>
        console.warn("[ChoreoCardThumbnail] Could not load auth state:", error)
      );
  }

  function handleContextMenu(e: MouseEvent) {
    e.preventDefault();
    const pointerType =
      "pointerType" in e
        ? String((e as PointerEvent).pointerType)
        : lastPointerType;
    if (
      onSelectionStart &&
      (longPressFired || (pointerType && pointerType !== "mouse"))
    ) {
      return;
    }
    loadAuthForMenu();
    contextMenuState = { open: true, x: e.clientX, y: e.clientY };
  }

  function closeContextMenu() {
    contextMenuState = { open: false };
  }

  const isSelected = $derived(
    selectedIds ? selectedIds.has(displayedSequence.id) : selected
  );
  const isInteractive = $derived(
    !!onPrimaryAction || !!onSelectionStart || !!onSelectionToggle
  );

  // The same sequence is on screen twice whenever an overlay stacks over a
  // grid: the variation picker modal, the "add sequences" sheet, the smart
  // collection builder. Two elements carrying `sequence-<id>` abort the next
  // view transition with InvalidStateError, so the name is claimed rather than
  // stamped. The grid card mounts first and keeps the name; the overlay copy
  // renders without one. See view-transition-name-registry.
  let morphName = $state<string | undefined>(undefined);

  $effect(() => {
    const name = `sequence-${displayedSequence.id}`;
    const release = claimViewTransitionName(name, (granted) => {
      morphName = granted ? name : undefined;
    });
    return () => {
      release();
      morphName = undefined;
    };
  });

  onDestroy(() => {
    cancelSelectionLongPress();
    if (clickSuppressionTimer !== null) {
      clearTimeout(clickSuppressionTimer);
    }
    if (hoverTimer !== null) {
      clearTimeout(hoverTimer);
    }
    cancelHoverDwell();
    swapTracker.left();
    // The virtualized grid recycles cards out from under an open preview.
    cardHoverPreview.dismiss(displayedSequence.id);
  });
</script>

{#snippet cardContents()}
  {@const viewing = resolveViewingProps(
    getSettings(),
    displayedSequence,
    collectionPropType
  ).config}
  <!-- view-transition-name enables Google Photos-style morph animation to
       /sequence/[id]. Undefined on any duplicate copy of this sequence that is
       mounted at the same time (see the morph-name claim above). -->
  <div
    bind:this={thumbnailContainerEl}
    class="thumbnail-container"
    class:crossfade={variationCount > 0}
    style:view-transition-name={morphName}
  >
    <PropAwareThumbnail
      bind:this={thumbnailRef}
      sequence={displayedSequence}
      leftPropType={viewing.leftPropType}
      rightPropType={viewing.rightPropType}
      catDogModeEnabled={viewing.catDogMode}
      {lightMode}
      {eager}
      {handPathMode}
      {showLeftMotion}
      {showRightMotion}
      {addWord}
      {addDifficultyLevel}
      gridCard
      {shareRender}
      {prepareNext}
      onPictureShown={(source) => {
        pictureShown = true;
        swapTracker.shown(source);
      }}
    />

    {#if previewActive}
      {#await import("#lib/shared/browse/components/hover-preview/CardHoverPreviewLayer.svelte") then mod}
        <mod.default
          sequence={displayedSequence}
          {collectionPropType}
          instant={morphDriven}
          headerFrac={sheetHeaderFrac}
          onReady={() => previewReadyResolve?.()}
        />
      {/await}
    {/if}

    {#if morphStaging && morphRegions}
      <SheetMorphOverlay
        src={morphSrc}
        regions={morphRegions}
        boxWidth={morphBox.w}
        boxHeight={morphBox.h}
      />
    {/if}
  </div>

  <SyncStatusBadge status={displayedSequence.syncStatus} />

  {#if (showLength && stepCount > 0) || (displayedSequence.publicPerformanceCount ?? 0) > 0}
    <span class="card-info">
      {#if showLength && stepCount > 0}
        <span class="card-badge step-count">
          {tDynamic(
            stepCount === 1 ? "create_deep_step_count_one" : "browse_n_steps",
            { count: stepCount }
          )}
        </span>
      {/if}
      {#if (displayedSequence.publicPerformanceCount ?? 0) > 0}
        <span
          class="card-badge performance-count"
          aria-label={tDynamic(
            displayedSequence.publicPerformanceCount === 1
              ? "browse_results_public_performance_one"
              : "browse_results_public_performance_many",
            { count: displayedSequence.publicPerformanceCount ?? 0 }
          )}
          title={tDynamic(
            displayedSequence.publicPerformanceCount === 1
              ? "browse_results_public_performance_one"
              : "browse_results_public_performance_many",
            { count: displayedSequence.publicPerformanceCount ?? 0 }
          )}
        >
          <i class="fas fa-play" aria-hidden="true"></i>
          {displayedSequence.publicPerformanceCount}
        </span>
      {/if}
    </span>
  {/if}

  {#if selectionMode || isLongPressing}
    <span
      class="selection-indicator"
      class:checked={isSelected}
      class:pressing={isLongPressing}
      aria-hidden="true"
    >
      {#if isSelected}
        <i class="fas fa-check"></i>
      {/if}
    </span>
  {/if}
{/snippet}

{#snippet cardChips()}
  <!-- One row so the chips can never land on top of each other, and so adding
       a third later doesn't need new positioning math. The chips are siblings
       of the card's own button, never children of it: a button inside a
       button is invalid HTML, and screen readers read the inner one as part
       of the card's name. -->
  <div class="card-chips">
    {#if !selectionMode}
      <PreviewPlayChip playing={previewActive} onToggle={handleChipToggle} />
    {/if}
    <VariationPill
      currentIndex={currentVariationIndex}
      totalCount={variationCount}
      onCycle={handleCycleVariation}
    />
  </div>
{/snippet}

{#if isInteractive}
  <!-- The card is a tile with one real control, the button that fills it,
       plus the chips beside that button. Hover and the context menu belong
       to the whole tile; the click, the hold and the ghost's target belong
       to the button. -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="choreo-card interactive"
    data-sequence-id={displayedSequence.id}
    class:selected={isSelected}
    class:selection-mode={selectionMode}
    class:long-pressing={isLongPressing}
    class:light-mode={lightMode}
    style:--selection-hold-duration={`${LONG_PRESS_MS}ms`}
    oncontextmenu={handleContextMenu}
    onpointerenter={handlePointerEnter}
    onpointerleave={handlePointerLeave}
  >
    <button
      type="button"
      class="card-action"
      data-ghost={selectionMode ? undefined : "safe"}
      data-ghost-kind={selectionMode ? undefined : "gallery-item"}
      data-ghost-linger={selectionMode ? undefined : ""}
      onclick={handlePrimaryAction}
      onpointerdown={handleSelectionPointerDown}
      onpointermove={handleSelectionPointerMove}
      onpointerup={cancelSelectionLongPress}
      onpointercancel={cancelSelectionLongPress}
      aria-pressed={selectionMode ? isSelected : undefined}
      aria-label={selectionMode
        ? `${isSelected ? "Deselect" : "Select"} ${displayedSequence.name || displayedSequence.word || "sequence"}`
        : undefined}
    >
      {@render cardContents()}
    </button>
    {@render cardChips()}
  </div>
{:else}
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class="choreo-card static"
    data-sequence-id={displayedSequence.id}
    class:light-mode={lightMode}
    oncontextmenu={handleContextMenu}
  >
    {@render cardContents()}
    {@render cardChips()}
  </div>
{/if}

<ContextMenu
  menuState={contextMenuState}
  items={contextMenuItems}
  onClose={closeContextMenu}
/>

<ConfirmDialog
  bind:isOpen={removeConfirmOpen}
  title={t("browse_audit_delete_one_title")}
  message={t("browse_audit_delete_one_message")}
  confirmText={t("browse_audit_delete_permanently")}
  cancelText={t("browse_audit_keep")}
  variant="danger"
  onConfirm={performRemove}
  onCancel={() => {
    removeConfirmOpen = false;
    removeTarget = null;
  }}
/>

<style>
  .choreo-card {
    position: relative;
    border-radius: 0;
    overflow: hidden;
    background: transparent;
    border: none;
    color: var(--theme-text);
    display: block;
    width: 100%;
    padding: 0;
    margin: 0;

    container-type: inline-size;
    container-name: choreo-card;

    touch-action: pan-y;
    -webkit-touch-callout: none;
  }

  .choreo-card.interactive {
    cursor: pointer;
    transition: transform var(--transition-fast);
  }

  .choreo-card.interactive:hover {
    transform: scale(1.02);
  }

  .choreo-card.static {
    cursor: default;
  }

  /* Active state - brief feedback on touch/mobile only */
  @media (hover: none) and (pointer: coarse) {
    .choreo-card.interactive:active {
      transform: scale(0.98);
      transition-duration: var(--duration-instant);
    }
  }

  /* The card's one real control. It fills the card so the whole picture is
     the target; the chips sit beside it as siblings, so no control nests in
     another. */
  .card-action {
    display: block;
    width: 100%;
    margin: 0;
    padding: 0;
    border: none;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: inherit;
    cursor: pointer;
    touch-action: pan-y;
    -webkit-touch-callout: none;
  }

  /* The card clips its overflow, so a ring on the inner button would be cut
     off. The card draws it instead, around the whole tile as before. */
  .card-action:focus-visible {
    outline: none;
  }

  .choreo-card.interactive:has(> .card-action:focus-visible) {
    outline: 2px solid var(--theme-accent);
    outline-offset: 2px;
  }

  .choreo-card.selected {
    outline: 2px solid color-mix(in srgb, var(--semantic-info) 80%, transparent);
    outline-offset: 2px;
  }

  .choreo-card.selection-mode.selected {
    outline-color: var(--theme-accent);
    box-shadow: inset 0 0 0 3px
      color-mix(in srgb, var(--theme-accent) 82%, transparent);
  }

  .choreo-card.long-pressing {
    transform: scale(0.985);
  }

  .selection-indicator {
    position: absolute;
    top: 8px;
    left: 8px;
    z-index: 12;
    display: flex;
    align-items: center;
    justify-content: center;
    width: clamp(28px, 12cqw, 40px);
    aspect-ratio: 1;
    border: 2px solid rgba(255, 255, 255, 0.88);
    border-radius: 50%;
    background: rgba(8, 10, 16, 0.72);
    color: var(--theme-text-on-accent, #fff);
    font-size: clamp(11px, 4.5cqw, 16px);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.42);
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard),
      transform var(--duration-fast) var(--ease-standard);
  }

  .selection-indicator.checked {
    border-color: var(--theme-accent);
    background: var(--theme-accent);
    transform: scale(1.06);
  }

  .selection-indicator.pressing {
    animation: selection-hold var(--selection-hold-duration) linear both;
  }

  @keyframes selection-hold {
    from {
      box-shadow:
        0 2px 10px rgba(0, 0, 0, 0.42),
        inset 0 0 0 0 var(--theme-accent);
    }
    to {
      box-shadow:
        0 2px 10px rgba(0, 0, 0, 0.42),
        inset 0 0 0 14px var(--theme-accent);
    }
  }

  /* Light mode: transparent background, images handle their own bg */
  .choreo-card.light-mode {
    background: transparent;
  }

  /* Thumbnail container for crossfade animation */
  .thumbnail-container {
    width: 100%;
    height: 100%;
    /* Anchors the preview layer, which fills this box in place of the static
       thumbnail. */
    position: relative;
  }

  /* Bottom-right corner — centered, these sat on top of the card's beat cells
     (worst on mobile 2-col grids where a chip covered whole pictographs).
     Above the preview layer so the chips stay usable while it animates. */
  .card-chips {
    position: absolute;
    bottom: 6px;
    right: 6px;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  /* The card's info corner: small facts about the sequence (its length, its
     public performances), one row at the bottom left. */
  .card-info {
    position: absolute;
    bottom: 6px;
    left: 6px;
    z-index: 10;
    display: flex;
    align-items: center;
    gap: 4px;
    pointer-events: none;
  }

  /* A narrow card has no room for the length beside the chips: with play and
     the variation counter it needs about 200px in German ("4 Schritte"), and
     about 150px beside play alone. There it sat half under the play button.
     The card already shows every step, numbered, so a card that narrow leaves
     the length out instead. */
  @container choreo-card (max-width: 209px) {
    /* The chips are other components' buttons, so the child test is global. */
    .choreo-card:has(.card-chips > :global(:nth-child(2))) .step-count {
      display: none;
    }
  }
  @container choreo-card (max-width: 149px) {
    .step-count {
      display: none;
    }
  }

  .card-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35em;
    min-height: 24px;
    padding: 0 8px;
    border: 1px solid var(--theme-stroke);
    border-radius: 999px;
    background: color-mix(in srgb, var(--theme-card-bg) 88%, transparent);
    color: var(--theme-text);
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
    pointer-events: none;
    backdrop-filter: blur(8px);
  }

  .step-count {
    font-weight: 600;
    color: var(--theme-text-dim, var(--theme-text));
    font-variant-numeric: tabular-nums;
  }

  .performance-count i {
    color: var(--theme-accent);
    font-size: 0.8em;
  }

  /* Smooth crossfade when cycling variations */
  .thumbnail-container.crossfade :global(img),
  .thumbnail-container.crossfade :global(.placeholder) {
    transition: opacity var(--duration-normal) var(--ease-standard-out);
  }

  /* On mobile, suppress the morph view-transition-name so the drawer
     slide-up animation isn't fighting with a morph animation */
  @media (max-width: 767px) {
    .thumbnail-container {
      view-transition-name: none !important;
    }
  }

  /* Accessibility: Respect user's motion preferences */
  @media (prefers-reduced-motion: reduce) {
    .choreo-card {
      transition: none;
    }
    .choreo-card.interactive:hover,
    .choreo-card.interactive:active {
      transform: none;
    }
    .selection-indicator {
      transition: none;
    }
    .thumbnail-container.crossfade :global(img),
    .thumbnail-container.crossfade :global(.placeholder) {
      transition: none;
    }
    .selection-indicator.pressing {
      animation: none;
    }
  }
</style>
