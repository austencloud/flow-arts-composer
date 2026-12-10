<!--
CollectionDetailView.svelte

Inside one collection: header (back, icon, name, count, options) above the
same sequence grid the gallery uses, showing just this collection's members.

The collection doc is a live subscription for both owned and community
collections, so changes from another device update the member list immediately.
Members are re-sorted to match the collection's own sequenceIds order because
batched Firestore reads return them shuffled. If the collection disappears or
becomes private while open, we bail back to the list instead of showing a ghost.
-->
<script lang="ts">
  import { actionIconClass } from "#lib/shared/ui/icons/action-icons.js";
  import { collectionDisplayName } from "#lib/shared/library/domain/collection-display-name.js";
  import { t } from "#lib/shared/i18n/i18n.svelte.js";
  import { untrack, onDestroy, onMount } from "svelte";
  import {
    peekPendingLibraryReveal,
    clearPendingLibraryReveal,
  } from "#lib/features/browse/state/pending-browse-intent.svelte.js";
  import type {
    CollectionAccessRole,
    LibraryCollection,
  } from "#lib/shared/library/domain/models/collection.js";
  import { isSystemCollection } from "#lib/shared/library/domain/models/collection.js";
  import type { LibrarySequence } from "#lib/shared/library/domain/models/library-sequence.js";
  import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
  import {
    subscribeToCollection,
    getCollectionSequences,
  } from "#lib/shared/library/services/collection-manager.js";
  import {
    getUserCollectionSequences,
    subscribeToPublicCollection,
  } from "#lib/features/library/services/public-collection-loader.js";
  import { collectionsState } from "#lib/features/library/state/collections-state.svelte.js";
  import { followedCollectionsState } from "#lib/features/library/state/followed-collections-state.svelte.js";
  import { communityCollectionsState } from "../state/community-collections-state.svelte";
  import { openSequenceViewer } from "#lib/shared/sequence-viewer/services/sequence-viewer-navigator.js";
  import BrowsePanel from "#lib/shared/browse/components/BrowsePanel.svelte";
  import GalleryFilterSheet from "#lib/features/browse/gallery-home/GalleryFilterSheet.svelte";
  import {
    bindBrowseQuery,
    tryGetBrowseQueryContext,
  } from "#lib/shared/browse/state/browse-query-state.svelte.js";
  import { responsiveLayoutManager } from "#lib/shared/create/services/responsive-layout-manager.js";
  import { createBrowseEngine } from "#lib/shared/browse/engine/create-browse-engine.svelte.js";
  import { BrowseSortMethod } from "#lib/shared/browse/domain/enums/browse-enums.js";
  import ContextMenu from "#lib/shared/components/context-menu/ContextMenu.svelte";
  import type {
    ContextMenuEntry,
    ContextMenuState,
  } from "#lib/shared/components/context-menu/context-menu-types.js";
  import ConfirmDialog from "#lib/shared/foundation/ui/ConfirmDialog.svelte";
  import AddSequencesSheet from "./AddSequencesSheet.svelte";
  import ScanCardSheet from "./ScanCardSheet.svelte";
  import { consumePendingScanIntent } from "#lib/features/browse/state/pending-scan-intent.svelte.js";
  import SelectionToolbar from "#lib/shared/components/selection/SelectionToolbar.svelte";
  import { createMultiSelectionState } from "#lib/shared/selection/state/create-multi-selection-state.svelte.js";
  import { getHapticFeedback } from "#lib/shared/application/get-haptic-feedback.js";
  import { openCollectionPickerForSequences } from "#lib/features/library/state/collection-picker-state.svelte.js";
  import { getLibraryRepository } from "#lib/shared/library/get-library-repository.js";
  import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
  import { userPreviewState } from "#lib/shared/debug/state/user-preview-state.svelte.js";
  import { toast } from "#lib/shared/toast/state/toast-state.svelte.js";
  import { getCollectionCollaborationManager } from "#lib/shared/library/get-collection-collaboration-manager.js";
  import { openShareCollectionSheet } from "#lib/shared/inbox/state/send-sequence-state.svelte.js";
  import BrowseHeaderSlot from "#lib/features/browse/shared/components/BrowseHeaderSlot.svelte";
  import { tryGetBrowseHeaderContext } from "#lib/shared/browse/context/browse-header-context.js";
  import { browser } from "$app/env";
  import { getBrowseLoader } from "#lib/shared/browse/get-browse-loader.js";
  import {
    collectionPlaceholderSteps,
    resolvePlaceholderSteps,
  } from "../services/collection-placeholder-steps";
  import { recordCollectionCardSteps } from "#lib/shared/library/services/collection-manager.js";

  let {
    collectionId,
    onBack,
    foreignOwnerId = null,
    ownerName,
    accessRole,
    embedded = false,
    backLabel = t("browse_ui_collections_tab"),
    preview = null,
    active = true,
  }: {
    /**
     * False from the tap that starts this page leaving. Its name, buttons
     * and Filters count leave the Browse bar on that tap, so the screen
     * arriving under the bar has the row to itself from its first frame.
     */
    active?: boolean;
    /**
     * The collection as the list that opened it already knows it (a feed
     * card's record). Shown until the live record arrives, so the icon, tint,
     * by-line count and placeholder count are right on the first frame.
     * Display only: nothing that acts on the collection reads it.
     */
    preview?: LibraryCollection | null;
    collectionId: string;
    onBack: () => void;
    /**
     * A side-by-side layout shows this view beside its list, so it keeps its
     * own header instead of handing the name and actions to the Browse bar.
     */
    embedded?: boolean;
    backLabel?: string;
    /**
     * Set when viewing someone ELSE's public collection (Community view).
     * Read-only: no rename/delete/remove, but still live across devices.
     */
    foreignOwnerId?: string | null;
    /** Creator credit shown under the name for foreign collections. */
    ownerName?: string;
    /** Present when this private collection was shared directly with the viewer. */
    accessRole?: CollectionAccessRole;
  } = $props();
  const collaborationManager = getCollectionCollaborationManager();
  // Inside Browse the bar owns the name, the actions and the selection
  // toolbar; this view keeps only the owner / count line above its grid.
  const header = tryGetBrowseHeaderContext();
  const inBar = $derived(!!header && !embedded);

  let collection = $state<LibraryCollection | null>(null);
  let members = $state<LibrarySequence[]>([]);
  let loadingMembers = $state(true);
  // The subscription's first answer decides "exists" vs "deleted"; until it
  // lands we can't tell the difference, so we hold off on the bail-out.
  let firstSnapshotSeen = $state(false);
  // A foreign collection that was deleted or made private answers with a
  // permission error, not an empty snapshot. A shared link can still land
  // here, so say so instead of showing a nameless, empty collection.
  let loadFailed = $state(false);
  let memberLoadEpoch = 0;

  const selectionState = createMultiSelectionState({
    getAllIds: () => members.map((member) => member.id),
    onModeChange: () => getHapticFeedback()?.trigger("selection"),
  });

  // The members are loaded here (batch reads by id, because a collection can
  // hold sequences no browsable pool contains), then handed to an engine so
  // this view gets the same search / sort / filters every other browse surface
  // has. Ephemeral: a collection is somewhere you visit, not a workspace whose
  // filters should outlive the visit.
  //
  // CURATED leads the sort menu and is the default — the owner's own order is
  // the point of a manual collection, and any automatic sort destroys it.
  const engine = createBrowseEngine({
    persistKey: null,
    initialSource: "my-library",
    sources: ["my-library"],
    initialSort: BrowseSortMethod.CURATED,
    sections: false,
  });

  $effect(() => {
    engine.setPool(members as SequenceData[]);
  });

  onDestroy(() => engine.destroy());

  // Browse's one query: what you searched and filtered for elsewhere carries
  // into the collection, and back out again.
  const browseQuery = tryGetBrowseQueryContext();
  bindBrowseQuery(browseQuery, () => engine);

  // Filters open the same sheet as every other Browse grid: from the bottom
  // on phones and tablets, from the side on desktop.
  let filterSheetOpen = $state(false);
  let isSideBySide = $state(false);
  onMount(() => {
    isSideBySide = responsiveLayoutManager.shouldUseSideBySideLayout();
    return responsiveLayoutManager.onLayoutChange(() => {
      isSideBySide = responsiveLayoutManager.shouldUseSideBySideLayout();
    });
  });

  // "Show me what I just filed here." The save toast parks the sequence id
  // before routing to this collection; the panel scrolls to its card once
  // the pool holds it. The collection's own order is kept — the new member
  // sits at the end, which is where the owner put it.
  let revealSequenceId = $state<string | null>(null);
  $effect(() => {
    const id = peekPendingLibraryReveal();
    if (!id) return;
    untrack(() => {
      revealSequenceId = id;
    });
  });
  function finishReveal(id: string) {
    clearPendingLibraryReveal(id);
    revealSequenceId = null;
  }

  const isSystem = $derived(!!collection && isSystemCollection(collection));
  const isShared = $derived(!!foreignOwnerId && !!accessRole);
  const previewReadOnly = $derived(userPreviewState.isActive);
  const canEdit = $derived(
    !previewReadOnly && (!foreignOwnerId || accessRole === "editor")
  );
  const canManageAccess = $derived(!previewReadOnly && !foreignOwnerId);
  // What the page draws while the live record is on its way.
  const shown = $derived(
    collection ?? (preview?.id === collectionId ? preview : null)
  );
  const tileColor = $derived(shown?.color ?? "var(--theme-accent)");
  // The same question asked of what the page shows, for whether the options
  // button stands in the header from the first frame.
  const shownIsSystem = $derived(!!shown && isSystemCollection(shown));

  $effect(() => {
    const id = collectionId;
    const owner = foreignOwnerId;
    const effectiveUserId = authState.effectiveUserId;
    const isCurrentIdentity = () =>
      authState.effectiveUserId === effectiveUserId;
    firstSnapshotSeen = false;
    loadFailed = false;
    collection = null;
    members = [];
    loadingMembers = true;
    untrack(() => selectionState.exit());
    memberLoadEpoch++;

    if (owner) {
      // Follow state powers the header button; idempotent if already live.
      followedCollectionsState.ensureStarted();
      let previousFingerprint: string | null = null;
      const handleCollection = (col: LibraryCollection | null) => {
        if (!isCurrentIdentity()) return;
        firstSnapshotSeen = true;
        if (!col) {
          memberLoadEpoch++;
          onBack();
          return;
        }

        collection = col;
        const fingerprint =
          `${col.updatedAt.getTime()}:${col.sequenceCount}:` +
          col.sequenceIds.join("\u0000");
        if (fingerprint !== previousFingerprint) {
          previousFingerprint = fingerprint;
          void loadForeignMembers(owner, id, col);
        }
      };
      const handleError = (err: Error) => {
        if (!isCurrentIdentity()) return;
        console.error(
          "[CollectionDetail] Collection subscription failed:",
          err
        );
        memberLoadEpoch++;
        if (!collection) loadFailed = true;
        loadingMembers = false;
      };
      const unsubscribe = accessRole
        ? collaborationManager.subscribeToCollection(
            owner,
            id,
            accessRole,
            handleCollection,
            handleError
          )
        : subscribeToPublicCollection(
            owner,
            id,
            (col) => {
              handleCollection(col);
            },
            (err) => {
              handleError(err);
            }
          );
      return () => {
        memberLoadEpoch++;
        unsubscribe();
      };
    }

    const unsubscribe = subscribeToCollection(id, (col) => {
      if (!isCurrentIdentity()) return;
      const wasFirst = !firstSnapshotSeen;
      firstSnapshotSeen = true;

      if (!col) {
        // Deleted (or never existed) — a detail view of nothing helps no one.
        memberLoadEpoch++;
        onBack();
        return;
      }

      const previousIds = collection?.sequenceIds;
      collection = col;

      if (wasFirst) {
        void loadMembers(id, col);
        return;
      }

      // Live update after the initial load. Removals we can apply locally;
      // an addition means a sequence we haven't fetched yet, so refetch.
      const hasNewId = col.sequenceIds.some(
        (sid) => !previousIds?.includes(sid)
      );
      if (hasNewId) {
        void loadMembers(id, col);
      } else {
        memberLoadEpoch++;
        members = sortByCollectionOrder(
          members.filter((m) => col.sequenceIds.includes(m.id)),
          col.sequenceIds
        );
        loadingMembers = false;
      }
    });

    return () => {
      memberLoadEpoch++;
      unsubscribe();
    };
  });

  async function loadForeignMembers(
    owner: string,
    id: string,
    col: LibraryCollection
  ) {
    const epoch = ++memberLoadEpoch;
    loadingMembers = true;
    try {
      const fetched = accessRole
        ? await collaborationManager.loadMembers(owner, id)
        : await getUserCollectionSequences(owner, id);
      if (
        epoch !== memberLoadEpoch ||
        id !== collectionId ||
        owner !== foreignOwnerId
      )
        return;
      members = sortByCollectionOrder(fetched, col.sequenceIds);
    } catch (err) {
      console.error(
        "[CollectionDetail] Failed to load public collection:",
        err
      );
    } finally {
      if (
        epoch === memberLoadEpoch &&
        id === collectionId &&
        owner === foreignOwnerId
      ) {
        loadingMembers = false;
      }
    }
  }

  async function loadMembers(id: string, col: LibraryCollection) {
    const epoch = ++memberLoadEpoch;
    loadingMembers = true;
    try {
      const fetched = await getCollectionSequences(id);
      // Guard against a stale response after the user navigated to another
      // collection while this fetch was in flight.
      if (epoch !== memberLoadEpoch || id !== collectionId) return;
      members = sortByCollectionOrder(fetched, col.sequenceIds);
    } catch (err) {
      console.error("[CollectionDetail] Failed to load members:", err);
    } finally {
      if (epoch === memberLoadEpoch && id === collectionId) {
        loadingMembers = false;
      }
    }
  }

  function sortByCollectionOrder(
    seqs: LibrarySequence[],
    orderedIds: readonly string[]
  ): LibrarySequence[] {
    const rank = new Map(orderedIds.map((sid, i) => [sid, i]));
    return [...seqs].sort(
      (a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity)
    );
  }

  function handleSequenceAction(
    action: string,
    sequence: SequenceData,
    variations?: SequenceData[]
  ) {
    if (action === "view-detail") {
      openSequenceViewer(sequence, {
        source: "browse_collection",
        collectionPropType: collection?.propType,
        returnPath: "/browse",
        returnLabel: collection
          ? collectionDisplayName(collection)
          : t("browse_audit_collection"),
        variations,
      });
    }
  }

  function handleRemoveFromCollection(sequenceId: string) {
    if (previewReadOnly) return;
    // toggle() sees the sequence is a member and removes it; the collection
    // subscription then drops it from the grid.
    if (foreignOwnerId && accessRole === "editor") {
      void collaborationManager.mutate(foreignOwnerId, collectionId, {
        type: "remove",
        sequenceIds: [sequenceId],
      });
      return;
    }
    void collectionsState.toggle(sequenceId, collectionId);
  }

  function toggleSelection(sequence: SequenceData): void {
    selectionState.toggle(sequence.id);
    getHapticFeedback()?.trigger("selection");
  }

  // Cards enter and toggle selection through the panel; the toolbar above stays
  // this view's own, because its primary action ("Remove from this collection")
  // only exists here. hideSelectionToolbar keeps the two from stacking.
  const panelSelection = {
    get active() {
      return selectionState.active;
    },
    get selectedIds() {
      return selectionState.selectedIds;
    },
    enter: (sequence?: SequenceData) => selectionState.enter(sequence?.id),
    toggle: toggleSelection,
    selectAll: () => selectAllMembers(),
    clear: () => clearSelection(),
    exit: () => selectionState.exit(),
    openPrimaryAction: () => void removeSelectedFromCollection(),
  };

  function selectAllMembers(): void {
    selectionState.selectAll();
    getHapticFeedback()?.trigger("selection");
  }

  function clearSelection(): void {
    selectionState.clear();
    getHapticFeedback()?.trigger("selection");
  }

  function openAddSelectedToCollection(): void {
    if (previewReadOnly) return;
    if (selectionState.selectedCount === 0) return;
    openCollectionPickerForSequences({
      sequenceIds: [...selectionState.selectedIds],
      onComplete: () => selectionState.exit(),
    });
  }

  let removingSelected = $state(false);

  async function removeSelectedFromCollection(): Promise<void> {
    if (previewReadOnly) return;
    if (removingSelected || selectionState.selectedCount === 0) return;
    const selectedIds = [...selectionState.selectedIds];
    removingSelected = true;

    try {
      if (foreignOwnerId && accessRole === "editor") {
        await collaborationManager.mutate(foreignOwnerId, collectionId, {
          type: "remove",
          sequenceIds: selectedIds,
        });
        selectionState.exit();
        return;
      }
      const result = await collectionsState.removeMany(
        selectedIds,
        collectionId
      );
      if (!result) return;

      selectionState.removeIds([
        ...result.removedSequenceIds,
        ...result.alreadyAbsentSequenceIds,
      ]);
      if (
        result.unprocessedSequenceIds.length === 0 ||
        selectionState.selectedCount === 0
      ) {
        selectionState.exit();
      }
    } finally {
      removingSelected = false;
    }
  }

  let sequenceDeleteConfirmOpen = $state(false);
  let sequenceDeleteTargets = $state<string[]>([]);
  let deletingSequences = $state(false);

  const sequenceDeleteTitle = $derived(
    sequenceDeleteTargets.length === 1
      ? t("browse_audit_delete_one_title")
      : t("browse_audit_delete_many_title", {
          count: sequenceDeleteTargets.length,
        })
  );
  const sequenceDeleteMessage = $derived(
    sequenceDeleteTargets.length === 1
      ? t("browse_audit_delete_one_message")
      : t("browse_audit_delete_many_message")
  );

  function openSequenceDelete(): void {
    const selectedIds = [...selectionState.selectedIds];
    if (selectedIds.length === 0) return;

    const currentUserId = authState.effectiveUserId;
    const includesSharedSequence = selectedIds.some((sequenceId) => {
      const member = members.find((sequence) => sequence.id === sequenceId);
      return !!member?.ownerId && member.ownerId !== currentUserId;
    });
    if (includesSharedSequence) {
      toast.info(t("browse_audit_shared_delete_restriction"));
      return;
    }

    sequenceDeleteTargets = selectedIds;
    sequenceDeleteConfirmOpen = true;
  }

  async function deleteSelectedSequences(): Promise<void> {
    if (deletingSequences || sequenceDeleteTargets.length === 0) return;
    const ids = [...sequenceDeleteTargets];
    deletingSequences = true;

    try {
      await getLibraryRepository().deleteSequences(ids);
      toast.success(
        ids.length === 1
          ? t("browse_audit_deleted_one")
          : t("browse_audit_deleted_many", { count: ids.length })
      );
      selectionState.exit();
      sequenceDeleteTargets = [];
    } catch (error) {
      console.error("[CollectionDetail] Permanent delete failed:", error);
      toast.error(
        ids.length === 1
          ? t("browse_audit_delete_failed_one")
          : t("browse_audit_delete_failed_many")
      );
    } finally {
      deletingSequences = false;
    }
  }

  function cancelSequenceDelete(): void {
    sequenceDeleteConfirmOpen = false;
    sequenceDeleteTargets = [];
  }

  // Build-from-inside: the add-sequences browser overlay.
  let addSheetOpen = $state(false);
  // File physical cards: the camera scan sheet. A phone that arrived via the
  // desktop's handoff QR (?scan=1 deep link) has a pending intent stashed —
  // consume it (one-shot) and open the scanner straight away. Foreign
  // (read-only) collections never scan.
  const pendingScan = consumePendingScanIntent();
  let scanSheetOpen = $state(
    pendingScan === collectionId && !foreignOwnerId && !previewReadOnly
  );

  // ── Header options (rename / delete) ─────────────────────────────
  let menuState: ContextMenuState = $state({ open: false });
  let renaming = $state(false);
  let renameValue = $state("");
  let deleteConfirmOpen = $state(false);
  let leaveConfirmOpen = $state(false);

  const menuItems: ContextMenuEntry[] = $derived.by(() => {
    const items: ContextMenuEntry[] = canEdit
      ? [
          {
            id: "select-sequences",
            label: t("browse_ui_select_sequences"),
            icon: "fa-check-double",
            disabled: loadingMembers || members.length === 0,
            action() {
              menuState = { open: false };
              selectionState.enter();
            },
          },
        ]
      : [];

    if (!isSystem && canManageAccess) {
      items.push(
        {
          id: "share",
          label: t("browse_audit_share_collection"),
          icon: "fa-user-plus",
          action() {
            menuState = { open: false };
            if (collection) openShareCollectionSheet(collection);
          },
        },
        {
          id: "rename",
          label: t("browse_audit_rename"),
          icon: "fa-pen",
          action() {
            menuState = { open: false };
            renameValue = collection?.name ?? "";
            renaming = true;
          },
        },
        { type: "separator" },
        {
          id: "delete",
          label: t("browse_audit_delete_collection"),
          icon: "fa-trash",
          danger: true,
          action() {
            menuState = { open: false };
            deleteConfirmOpen = true;
          },
        }
      );
    } else if (isShared && !previewReadOnly) {
      if (accessRole === "editor") {
        items.push({
          id: "rename",
          label: t("browse_audit_rename"),
          icon: "fa-pen",
          action() {
            menuState = { open: false };
            renameValue = collection?.name ?? "";
            renaming = true;
          },
        });
      }
      if (items.length > 0) items.push({ type: "separator" });
      items.push({
        id: "leave",
        label: t("browse_audit_leave_collection"),
        icon: "fa-right-from-bracket",
        danger: true,
        action() {
          menuState = { open: false };
          leaveConfirmOpen = true;
        },
      });
    }

    return items;
  });

  function handleOptions(e: MouseEvent) {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    menuState = { open: true, x: rect.right, y: rect.bottom + 4 };
  }

  function handleHeaderContextMenu(e: MouseEvent) {
    if (menuItems.length === 0) return;
    e.preventDefault();
    menuState = { open: true, x: e.clientX, y: e.clientY };
  }

  async function commitRename() {
    renaming = false;
    if (previewReadOnly) return;
    const name = renameValue.trim();
    if (!collection || !name || name === collection.name) return;
    const wasPublic = collection.isPublic;
    if (foreignOwnerId && accessRole === "editor") {
      try {
        await collaborationManager.mutate(foreignOwnerId, collectionId, {
          type: "rename",
          name,
        });
      } catch (error) {
        console.error("[CollectionDetail] Shared rename failed:", error);
        toast.error(t("browse_audit_rename_failed"));
      }
      return;
    }
    const ok = await collectionsState.rename(collectionId, name);
    // A public collection's name is showing in the Community feed too.
    if (ok && wasPublic) communityCollectionsState.invalidate();
  }

  function handleRenameKeydown(e: KeyboardEvent) {
    if (e.key === "Enter") {
      e.preventDefault();
      void commitRename();
    } else if (e.key === "Escape") {
      e.preventDefault();
      renaming = false;
    }
  }

  async function performDelete() {
    deleteConfirmOpen = false;
    if (previewReadOnly) return;
    const wasPublic = collection?.isPublic ?? false;
    const ok = await collectionsState.remove(collectionId);
    if (ok) {
      // A deleted public collection would ghost in the cached Community feed.
      if (wasPublic) communityCollectionsState.invalidate();
      onBack();
    }
  }

  async function leaveCollection() {
    leaveConfirmOpen = false;
    if (previewReadOnly) return;
    if (!foreignOwnerId || !authState.user?.uid) return;
    try {
      await collaborationManager.removeAccess(
        foreignOwnerId,
        collectionId,
        authState.user.uid
      );
      onBack();
    } catch (error) {
      console.error("[CollectionDetail] Leave collection failed:", error);
      toast.error(t("browse_audit_leave_failed"));
    }
  }

  function countLabel(n: number): string {
    return n === 1
      ? t("browse_audit_one_sequence", { count: n })
      : t("browse_audit_many_sequences", { count: n });
  }

  // Foreign collections arrive with sequenceCount already normalized to
  // PUBLIC members (public-collection-loader module invariant), so the
  // header shows it immediately — no blank while members stream in. Owners
  // see their own full-id count.
  // The opening list's record stands in until the live one lands, so the
  // by-line is whole on the first frame.
  const visibleCount = $derived(
    foreignOwnerId
      ? (shown?.sequenceCount ?? null)
      : (shown?.sequenceIds.length ?? null)
  );
  // The placeholders stand where the cards will: as many as the collection
  // holds (BrowsePanel caps it), today's default while the count is unknown.
  const placeholderCount = $derived(visibleCount ?? undefined);
  // And in the cards' own rows, when the public catalogue already in memory
  // says every card's length. A peek only: nothing is loaded or read for it.
  // A search, filter or other sort carried in from Browse would reorder or
  // drop cards, so those keep the even grid, as does anything not certain.
  const placeholderStepCounts = $derived.by(() => {
    if (!browser || !shown) return null;
    if (
      engine.searchQuery.trim() !== "" ||
      engine.activeFilters.size > 0 ||
      engine.sortMethod !== BrowseSortMethod.CURATED ||
      engine.sortDirection !== "asc"
    )
      return null;
    const owner = foreignOwnerId ?? authState.effectiveUserId;
    if (!owner) return null;
    return resolvePlaceholderSteps(
      shown,
      owner,
      getBrowseLoader().peekCatalog(),
      { publicView: !!foreignOwnerId && !accessRole }
    );
  });

  // The owner of a public collection keeps its stored card shapes current:
  // when the catalogue gives a certain answer for what the PUBLIC page shows,
  // the record is brought into line (once, only if it differs). Needs the live
  // record, not the opening preview.
  $effect(() => {
    // The catalogue peek is not reactive; the members finishing their load is
    // the cue to look again.
    void loadingMembers;
    if (!browser || !collection || foreignOwnerId || accessRole) return;
    if (previewReadOnly || !collection.isPublic) return;
    const owner = authState.effectiveUserId;
    if (!owner) return;
    const steps = collectionPlaceholderSteps(
      collection,
      owner,
      getBrowseLoader().peekCatalog(),
      { publicView: true }
    );
    if (steps) void recordCollectionCardSteps(collection, steps);
  });
</script>

{#snippet selectionToolbar()}
  <SelectionToolbar
    selectedCount={selectionState.selectedCount}
    totalCount={members.length}
    primaryLabel={t("browse_audit_remove_from_collection")}
    primaryIcon="fa-folder-minus"
    onPrimaryAction={removeSelectedFromCollection}
    primaryTone="danger"
    primaryBusy={removingSelected}
    secondaryLabel={t("browse_audit_add_to_collection")}
    secondaryIcon="fa-folder-plus"
    onSecondaryAction={openAddSelectedToCollection}
    dangerLabel={foreignOwnerId
      ? undefined
      : t("browse_audit_delete_permanently")}
    dangerIcon={foreignOwnerId ? undefined : "fa-trash"}
    onDangerAction={foreignOwnerId ? undefined : openSequenceDelete}
    onSelectAll={selectAllMembers}
    onClearSelection={clearSelection}
    showClearAction={false}
    actionsDisabled={removingSelected}
    onExitSelection={selectionState.exit}
  />
{/snippet}

{#snippet renameLeaf()}
  <!-- svelte-ignore a11y_autofocus -->
  <input
    type="text"
    class="rename-field"
    aria-label={t("browse_ui_collection_name")}
    bind:value={renameValue}
    onkeydown={handleRenameKeydown}
    onblur={() => void commitRename()}
    maxlength="60"
    autofocus
  />
{/snippet}

{#snippet headerActions()}
  <div
    class="header-tools"
    class:compact-chrome={header?.compactChrome}
    style="--tile-color: {tileColor};"
  >
    <!-- Every button is here on the page's first frame, disabled until the
         live record lands, so none pops in later and the title's box never
         changes after the page arrives. -->
    {#if !loadFailed && foreignOwnerId && !accessRole && !previewReadOnly}
      {@const following = followedCollectionsState.isFollowed(
        foreignOwnerId,
        collectionId
      )}
      <button
        type="button"
        class="header-action-btn follow-btn"
        class:following
        aria-label={following
          ? t("browse_audit_following")
          : t("browse_audit_follow")}
        aria-pressed={following}
        disabled={!collection}
        onclick={() => {
          if (following) {
            void followedCollectionsState.unfollow(
              foreignOwnerId,
              collectionId,
              "community_collection"
            );
          } else {
            void followedCollectionsState.follow(
              foreignOwnerId,
              collectionId,
              "community_collection"
            );
          }
        }}
      >
        <i
          class={`fas ${following ? "fa-check" : "fa-plus"}`}
          aria-hidden="true"
        ></i>
        <span
          >{following
            ? t("browse_audit_following")
            : t("browse_audit_follow")}</span
        >
      </button>
    {/if}

    {#if !loadFailed && !renaming && canEdit}
      <div class="header-actions">
        <button
          type="button"
          class="header-action-btn select-btn"
          aria-label={t("browse_ui_select_sequences")}
          disabled={loadingMembers || members.length === 0}
          onclick={() => selectionState.enter()}
        >
          <i class="fas fa-circle-check" aria-hidden="true"></i>
          <span>{t("browse_ui_select")}</span>
        </button>

        {#if !foreignOwnerId}
          <button
            type="button"
            class="header-action-btn"
            aria-label={t("browse_ui_add")}
            disabled={!collection}
            onclick={() => (addSheetOpen = true)}
          >
            <i class="fas fa-plus" aria-hidden="true"></i>
            <span>{t("browse_ui_add")}</span>
          </button>
          <button
            type="button"
            class="header-action-btn"
            aria-label={t("browse_ui_scan")}
            disabled={!collection}
            onclick={() => (scanSheetOpen = true)}
          >
            <i class="fas fa-qrcode" aria-hidden="true"></i>
            <span>{t("browse_ui_scan")}</span>
          </button>
        {/if}
      </div>
    {/if}

    {#if !loadFailed && !renaming && (!shownIsSystem || canEdit)}
      <button
        type="button"
        class="options-btn"
        disabled={!collection}
        aria-label={t("browse_ui_collection_options")}
        onclick={handleOptions}
      >
        <i class={actionIconClass("more")} aria-hidden="true"></i>
      </button>
    {/if}
  </div>
{/snippet}

{#if inBar}
  <BrowseHeaderSlot
    leaf={collection ? collectionDisplayName(collection) : null}
    leafContent={renaming ? renameLeaf : null}
    actions={headerActions}
    toolbar={selectionState.active ? selectionToolbar : null}
    accent={tileColor}
    {active}
  />
{/if}

<div
  class="collection-detail"
  class:in-bar={inBar}
  style="--tile-color: {tileColor};"
>
  {#if inBar}
    {#if !selectionState.active}
      <header class="detail-meta" oncontextmenu={handleHeaderContextMenu}>
        <span class="header-icon">
          <i class={`fas ${shown?.icon ?? "fa-folder"}`} aria-hidden="true"></i>
        </span>
        <span class="header-count" class:hidden-count={loadFailed}>
          {#if header?.compactChrome && collection}
            <!-- On a phone the bar above has room for only the start of the
                 name, so the whole name leads this line. -->
            <span class="meta-name"
              ><bdi>{collectionDisplayName(collection)}</bdi></span
            >
          {/if}
          {#if ownerName}{t("browse_audit_by_owner", { owner: ownerName })} ·
          {/if}{visibleCount !== null ? countLabel(visibleCount) : ""}
          {#if accessRole}
            <span class="permission-badge">
              <i
                class={`fas ${accessRole === "editor" ? "fa-pen" : "fa-eye"}`}
                aria-hidden="true"
              ></i>
              {accessRole === "editor"
                ? t("browse_audit_can_edit")
                : t("browse_audit_can_view")}
            </span>
          {/if}
        </span>
      </header>
    {/if}
  {:else if selectionState.active}
    {@render selectionToolbar()}
  {:else}
    <header class="detail-header" oncontextmenu={handleHeaderContextMenu}>
      <span class="header-icon">
        <i class={`fas ${shown?.icon ?? "fa-folder"}`} aria-hidden="true"></i>
      </span>

      {#if renaming}
        {@render renameLeaf()}
      {:else}
        <div class="header-text">
          <h2 class="header-name">
            <bdi>{collection ? collectionDisplayName(collection) : ""}</bdi>
          </h2>
          <span class="header-count" class:hidden-count={loadFailed}>
            {#if ownerName}{t("browse_audit_by_owner", { owner: ownerName })} ·
            {/if}{visibleCount !== null ? countLabel(visibleCount) : ""}
            {#if accessRole}
              <span class="permission-badge">
                <i
                  class={`fas ${accessRole === "editor" ? "fa-pen" : "fa-eye"}`}
                  aria-hidden="true"
                ></i>
                {accessRole === "editor"
                  ? t("browse_audit_can_edit")
                  : t("browse_audit_can_view")}
              </span>
            {/if}
          </span>
        </div>
      {/if}

      {@render headerActions()}
    </header>
  {/if}

  <div class="detail-body">
    {#if loadFailed}
      <div class="empty-state" role="status">
        <span class="empty-icon">
          <i class="fas fa-lock" aria-hidden="true"></i>
        </span>
        <p class="empty-title">
          {t("browse_audit_collection_unavailable_title")}
        </p>
        <p class="empty-hint">
          {t("browse_audit_collection_unavailable_hint")}
        </p>
        <button type="button" class="empty-cta" onclick={onBack}>
          <i class={actionIconClass("back")} aria-hidden="true"></i>
          <span>{t("browse_verified_back_to", { destination: backLabel })}</span
          >
        </button>
      </div>
    {:else if !loadingMembers && members.length === 0}
      <div class="empty-state">
        <span class="empty-icon">
          <i
            class={`fas ${collection?.icon ?? "fa-folder-open"}`}
            aria-hidden="true"
          ></i>
        </span>
        <p class="empty-title">{t("browse_ui_nothing_here_yet")}</p>
        <p class="empty-hint">
          {#if foreignOwnerId && !canEdit}
            {t("browse_audit_no_public_sequences")}
          {:else}
            {t("browse_audit_empty_collection_hint")}
          {/if}
        </p>
        {#if canEdit}
          {#if !foreignOwnerId}
            <button
              type="button"
              class="empty-cta"
              onclick={() => (addSheetOpen = true)}
            >
              <i class="fas fa-plus" aria-hidden="true"></i>
              <span>{t("browse_ui_add_sequences")}</span>
            </button>
            <button
              type="button"
              class="empty-cta"
              onclick={() => (scanSheetOpen = true)}
            >
              <i class="fas fa-qrcode" aria-hidden="true"></i>
              <span>{t("browse_ui_scan_a_card")}</span>
            </button>
          {/if}
        {/if}
      </div>
    {:else}
      <!-- Mounted from the first frame. While the members load it shows only
           the gallery's own placeholders (warming), sized by the same
           columns and padding as the cards, so one placeholder layer carries
           from the tap until the cards replace it. -->
      <BrowsePanel
        collectionPropType={collection?.propType}
        {engine}
        warming={loadingMembers}
        {placeholderCount}
        {placeholderStepCounts}
        layout="compact"
        eager={false}
        curatedSortLabel={t("browse_audit_collection_order")}
        toolbarVariant="embedded"
        hideToolbarSearch={!!browseQuery}
        headerChrome
        headerActive={active}
        onOpenFilters={() => (filterSheetOpen = true)}
        resultTotal={visibleCount ?? members.length}
        onSelect={(sequence, variations) =>
          handleSequenceAction("view-detail", sequence, variations)}
        selection={previewReadOnly ? undefined : panelSelection}
        showSelectionAction={false}
        hideSelectionToolbar
        {revealSequenceId}
        onRevealDone={finishReveal}
        collectionContext={canEdit
          ? {
              id: collectionId,
              name: collection
                ? collectionDisplayName(collection)
                : t("browse_audit_this_collection"),
              onRemove: handleRemoveFromCollection,
            }
          : undefined}
      />
    {/if}
  </div>
</div>

<GalleryFilterSheet
  {engine}
  bind:isOpen={filterSheetOpen}
  isMobile={!isSideBySide}
  allowSearch={!browseQuery}
  gridControls={{
    curatedSortLabel: t("browse_audit_collection_order"),
    collectionPropType: collection?.propType,
  }}
/>

<ContextMenu
  {menuState}
  items={menuItems}
  onClose={() => (menuState = { open: false })}
/>

<ConfirmDialog
  bind:isOpen={deleteConfirmOpen}
  title={t("browse_audit_delete_named_collection", {
    name: collection
      ? collectionDisplayName(collection)
      : t("browse_audit_collection"),
  })}
  message={t("browse_audit_delete_collection_message")}
  confirmText={t("action_delete")}
  cancelText={t("browse_audit_keep")}
  variant="danger"
  onConfirm={performDelete}
  onCancel={() => (deleteConfirmOpen = false)}
/>

<ConfirmDialog
  bind:isOpen={sequenceDeleteConfirmOpen}
  title={sequenceDeleteTitle}
  message={sequenceDeleteMessage}
  confirmText={t("browse_audit_delete_permanently")}
  cancelText={t("browse_audit_keep")}
  variant="danger"
  onConfirm={deleteSelectedSequences}
  onCancel={cancelSequenceDelete}
/>

<ConfirmDialog
  bind:isOpen={leaveConfirmOpen}
  title={t("browse_audit_leave_named_collection", {
    name: collection
      ? collectionDisplayName(collection)
      : t("browse_audit_collection"),
  })}
  message={t("browse_audit_leave_collection_message")}
  confirmText={t("browse_audit_leave_collection")}
  cancelText={t("browse_audit_stay")}
  variant="danger"
  onConfirm={leaveCollection}
  onCancel={() => (leaveConfirmOpen = false)}
/>

{#if addSheetOpen && canEdit}
  <AddSequencesSheet
    {collectionId}
    collectionOwnerId={foreignOwnerId}
    collectionName={collection?.name}
    initialMemberIds={collection?.sequenceIds ?? []}
    onClose={() => (addSheetOpen = false)}
  />
{/if}

{#if scanSheetOpen && !foreignOwnerId}
  <ScanCardSheet {collectionId} onClose={() => (scanSheetOpen = false)} />
{/if}

<style>
  .collection-detail {
    display: flex;
    flex: 1;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    container-type: inline-size;
    container-name: gallery;
  }

  .detail-header {
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    flex-shrink: 0;
  }

  .options-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 44px;
    height: 44px;
    flex-shrink: 0;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    border: 1.5px solid var(--theme-stroke, rgba(255, 255, 255, 0.1));
    border-radius: 12px;
    color: var(--theme-text, white);
    cursor: pointer;
    transition:
      background var(--duration-fast) var(--ease-standard),
      border-color var(--duration-fast) var(--ease-standard);
  }

  .options-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .options-btn:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--tile-color) 45%, transparent);
    background: color-mix(in srgb, var(--tile-color) 10%, var(--theme-card-bg));
  }

  .options-btn:focus-visible {
    outline: 2px solid var(--tile-color);
    outline-offset: 2px;
  }

  .header-tools {
    display: flex;
    align-items: center;
    gap: 12px;
    margin-left: auto;
    flex-shrink: 0;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 12px;
    flex-shrink: 0;
  }

  /* With the Browse bar carrying the name and actions, the first row of the
     content keeps the icon and the owner / count / permission line. */
  .detail-meta {
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 10px 12px 0;
    flex-shrink: 0;
  }

  .detail-meta .header-count {
    flex: 1 1 auto;
    min-width: 0;
  }

  .meta-name {
    display: block;
    overflow: hidden;
    color: var(--theme-text, #fff);
    font-weight: 700;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .header-action-btn {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding: 0 16px;
    flex-shrink: 0;
    border: 1px solid color-mix(in srgb, var(--tile-color) 45%, transparent);
    border-radius: 12px;
    background: color-mix(in srgb, var(--tile-color) 18%, transparent);
    color: var(--theme-text, white);
    font-size: var(--font-size-sm, 14px);
    font-weight: 600;
    cursor: pointer;
    transition: background var(--duration-fast) var(--ease-standard);
  }

  .header-action-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--tile-color) 30%, transparent);
  }

  .header-action-btn:focus-visible {
    outline: 2px solid var(--tile-color);
    outline-offset: 2px;
  }

  .header-action-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  /* Roomy layouts get the direct path. Narrow layouts keep Select sequences
     in the collection menu so the header still fits beside Add and Scan. */
  .select-btn {
    display: none;
  }

  @container gallery (min-width: 680px) {
    .select-btn {
      display: flex;
    }
  }

  @container browse-header (min-width: 680px) {
    .select-btn {
      display: flex;
    }
  }

  /* The phone header also holds Filters and search, so Select lives in the
     Filters sheet and the collection menu there and the name keeps its room. */
  .header-tools.compact-chrome .select-btn {
    display: none;
  }

  /* Follow/Following swap: reserve the wider state so the button's edge
	   doesn't jump when the label changes. */
  .follow-btn {
    min-width: 128px;
    justify-content: center;
  }

  .follow-btn.following {
    background: color-mix(in srgb, var(--tile-color) 32%, transparent);
  }

  .header-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 40px;
    flex-shrink: 0;
    border-radius: 11px;
    background: color-mix(in srgb, var(--tile-color) 20%, transparent);
    color: var(--tile-color);
    font-size: 16px;
  }

  .header-text {
    display: flex;
    flex-direction: column;
    gap: 1px;
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
  }

  .header-name {
    margin: 0;
    font-size: clamp(16px, 2.4cqi, 20px);
    font-weight: 700;
    color: var(--theme-text, white);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .header-count {
    display: block;
    min-width: 0;
    overflow: hidden;
    font-size: var(--font-size-compact, 12px);
    line-height: 1.2;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.6));
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .permission-badge {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    margin-left: 7px;
    padding: 2px 7px;
    border: 1px solid color-mix(in srgb, var(--tile-color) 36%, transparent);
    border-radius: 999px;
    background: color-mix(in srgb, var(--tile-color) 10%, transparent);
    color: color-mix(in srgb, var(--tile-color) 72%, white);
    font-weight: 650;
  }

  @container gallery (max-width: 520px) {
    .detail-header {
      gap: 8px;
      padding-inline: 8px;
    }

    .header-icon {
      display: none;
    }

    .header-actions {
      gap: 8px;
    }

    .header-actions .header-action-btn {
      width: 44px;
      min-width: 44px;
      padding: 0;
      justify-content: center;
    }

    .follow-btn {
      width: 44px;
      min-width: 44px;
      padding: 0;
    }

    .follow-btn span {
      display: none;
    }

    .header-actions .header-action-btn span {
      display: none;
    }
  }

  @container browse-header (max-width: 520px) {
    .header-tools {
      gap: 8px;
    }

    .header-actions {
      gap: 8px;
    }

    .header-actions .header-action-btn,
    .follow-btn {
      width: 44px;
      min-width: 44px;
      padding: 0;
      justify-content: center;
    }

    .header-actions .header-action-btn span,
    .follow-btn span {
      display: none;
    }
  }

  .rename-field {
    flex: 1;
    min-width: 0;
    height: 44px;
    padding: 0 14px;
    background: var(--theme-card-bg, rgba(255, 255, 255, 0.04));
    border: 1.5px solid color-mix(in srgb, var(--tile-color) 45%, transparent);
    border-radius: 12px;
    color: var(--theme-text, white);
    font-size: var(--font-size-sm, 14px);
    font-family: inherit;
  }

  .rename-field:focus {
    outline: none;
    border-color: color-mix(in srgb, var(--tile-color) 70%, transparent);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--tile-color) 14%, transparent);
  }

  .detail-body {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 4px 12px 16px;
  }

  .header-count.hidden-count {
    visibility: hidden;
  }

  .empty-state {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
    padding: clamp(32px, 10cqh, 80px) 24px;
    text-align: center;
  }

  .empty-icon {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 64px;
    height: 64px;
    border-radius: 18px;
    background: color-mix(in srgb, var(--tile-color) 14%, transparent);
    color: color-mix(in srgb, var(--tile-color) 80%, white);
    font-size: 24px;
  }

  .empty-title {
    margin: 0;
    font-size: var(--font-size-base, 16px);
    font-weight: 600;
    color: var(--theme-text, white);
  }

  .empty-hint {
    margin: 0;
    max-width: 380px;
    font-size: var(--font-size-sm, 14px);
    line-height: 1.5;
    color: var(--theme-text-dim, rgba(255, 255, 255, 0.65));
  }

  .empty-cta {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 44px;
    padding: 0 20px;
    margin-top: 6px;
    border: 1px solid color-mix(in srgb, var(--tile-color) 45%, transparent);
    border-radius: 12px;
    background: color-mix(in srgb, var(--tile-color) 18%, transparent);
    color: var(--theme-text, white);
    font-size: var(--font-size-sm, 14px);
    font-weight: 600;
    cursor: pointer;
    transition: background var(--duration-fast) var(--ease-standard);
  }

  .empty-cta:hover {
    background: color-mix(in srgb, var(--tile-color) 30%, transparent);
  }

  .empty-cta:focus-visible {
    outline: 2px solid var(--tile-color);
    outline-offset: 2px;
  }

  @media (prefers-reduced-motion: reduce) {
    .back-btn,
    .options-btn,
    .header-action-btn {
      transition: none;
    }
  }
</style>
