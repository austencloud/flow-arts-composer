/**
 * The normal browser's side of the carry: a guest's sequences arrive in the
 * address from an in-app browser (see `shared/carry/carry-param.ts`).
 *
 * The parameter is taken out of the address before anything else happens
 * (`takeCarryFromAddress`), then read once:
 *
 * - A guest, stamped within 15 minutes: the items are kept on this device
 *   (never on our side), newest first while the guest has free places, and the
 *   one that was open goes to Create. One short line says what came.
 * - A full account, stamped within 15 minutes: nothing is saved by itself. The
 *   open one goes to Create when Create is empty, and the line has a Save
 *   button that runs the normal save for each.
 * - Anyone, older: only the newest opens, as a shared sequence link does.
 *
 * Never doubles and never overwrites: an item whose content is already one of
 * this person's rows here, Create's draft, or the handoff waiting for Create,
 * is skipped, and every other item gets a new id. The open one goes to Create
 * only when Create is truly empty; otherwise it becomes a save instead.
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { db } from "#lib/shared/persistence/database/tka-database.js";
import {
  authState,
  awaitAuthSettled,
} from "#lib/shared/auth/state/auth-state.svelte.js";
import { ensureGuestIdentity } from "#lib/shared/auth/services/guest-identity.js";
import { getOwnedSequenceIdSet } from "#lib/shared/library/services/saved-sequence-ledger.js";
import { computeHash } from "#lib/shared/library/services/sequence-content-hasher.js";
import { GUEST_SAVE_CAP } from "#lib/shared/auth/domain/guest-access-config.js";
import { hydrateSequence } from "#lib/shared/navigation/services/sequence-hydrator.js";
import { navigationState } from "#lib/shared/navigation/state/navigation-state.svelte.js";
import { pendingEditSignal } from "#lib/shared/navigation/state/pending-edit-signal.svelte.js";
import { showToast } from "#lib/shared/toast/state/toast-state.svelte.js";
import { runAfterBootScreen } from "#lib/shared/application/services/boot-screen.js";
import { t } from "#lib/shared/i18n/i18n.svelte.js";
import { NAMED_IN_APP_BROWSERS } from "#lib/shared/auth/services/in-app-browser-detector.js";
import {
  isCarryFresh,
  readCarryValue,
  type CarryBundle,
  type CarryItem,
} from "#lib/shared/carry/carry-codec.js";
import {
  guestOwnedSequenceIds,
  saveSequenceOnDevice,
} from "#lib/features/library/services/device-only-save.js";
import { getDraftHead } from "#lib/features/create/shared/services/draft-storage.js";
import { draftModes } from "#lib/features/create/shared/state/create-module/draft-recovery-controller.svelte.js";

/** Where the person is looking, read once navigation has settled. */
export type CarryLanding =
  | "construct"
  | "create-door"
  | "saved-work"
  | "elsewhere";

export function carryLanding(): CarryLanding {
  const module = navigationState.currentModule;
  if (module === "create") {
    if (navigationState.isCreateFrontDoorOpen) return "create-door";
    return navigationState.activeTab === "construct"
      ? "construct"
      : "elsewhere";
  }
  if (
    module === "browse" &&
    navigationState.activeTab === "saved" &&
    !navigationState.isModuleHomeOpen("browse")
  ) {
    return "saved-work";
  }
  return "elsewhere";
}

export interface CarryLandingPlan {
  /** Create's first screen would hide the open one: go into Construct. */
  readonly move: boolean;
  /** The one handed to Create is what the person sees. */
  readonly onScreen: boolean;
  readonly button: "saved" | "open" | "save" | null;
}

/**
 * What the line does where the person landed. Never moves anyone except from
 * Create's first screen into Construct, and only when a sequence was handed
 * to Create (which happens only when Create is empty).
 */
export function planLanding(
  place: CarryLanding,
  arrival: {
    handed: boolean;
    handedSaved: boolean;
    saved: number;
    fullAccount: boolean;
  }
): CarryLandingPlan {
  const move = arrival.handed && place === "create-door";
  const where = move ? "construct" : place;
  const onScreen = arrival.handed && where === "construct";
  if (arrival.fullAccount) return { move, onScreen, button: "save" };
  const savesOffScreen =
    arrival.saved - (onScreen && arrival.handedSaved ? 1 : 0);
  let button: CarryLandingPlan["button"] = null;
  if (savesOffScreen > 0 && where !== "saved-work") {
    button = "saved";
  } else if (
    arrival.handed &&
    !onScreen &&
    !arrival.handedSaved &&
    (arrival.saved === 0 || where === "saved-work")
  ) {
    // Only an unsaved open one is out of sight (or the saves are already on
    // the page): the button opens it in Create.
    button = "open";
  }
  return { move, onScreen, button };
}

/** Once the boot screen has started to leave, so the line is seen. */
function afterLanding(go: (place: CarryLanding) => void): void {
  runAfterBootScreen(() => go(carryLanding()));
}

function goToConstruct(): void {
  void import("#lib/shared/navigation-coordinator/navigation-coordinator.svelte.js").then(
    ({ handleModuleChange }) => handleModuleChange("create", "construct")
  );
}

/** Create's handoff for a sequence to open on its next look (deep-link-sequence-handler). */
const PENDING_EDIT_KEY = "tka-pending-edit-sequence";
/** How long the guest's line stays up. */
const LINE_MS = 8000;

async function hashOf(sequence: SequenceData): Promise<string | null> {
  try {
    return await computeHash(sequence);
  } catch {
    return null;
  }
}

/** Letters, positions and the word, as a reopened file gets them. */
async function hydrated(sequence: SequenceData): Promise<SequenceData> {
  try {
    const full = await hydrateSequence(sequence, { loopDetector: null });
    // Hydration fills in derived data only. If it ever changed what the
    // sequence is, keep the carried copy and take only its word.
    if ((await hashOf(full)) === (await hashOf(sequence))) return full;
    return { ...sequence, word: full.word };
  } catch {
    return sequence;
  }
}

function nameFor(sequence: SequenceData): string {
  return sequence.word || sequence.name || "Sequence";
}

interface CreateState {
  /**
   * Create is truly empty: no handoff waiting, no stored head at all for
   * Construct (a cleared head counts as not empty), and no mode holding a
   * sequence with steps. Only then does the open one go to Create; opening
   * over a stored head would make Create's first autosave lose to the old
   * draft on reload.
   */
  readonly empty: boolean;
  /** Content hashes of what Create holds: the handoff and every draft. */
  readonly hashes: ReadonlySet<string>;
}

/**
 * What Create holds on this device, from its own draft storage. Anything that
 * cannot be read counts as not empty: when in doubt, Create is left alone.
 */
async function readCreateState(): Promise<CreateState> {
  const hashes = new Set<string>();
  let empty = true;
  try {
    const pending = localStorage.getItem(PENDING_EDIT_KEY);
    if (pending !== null) {
      empty = false;
      const hash = await hashOf(JSON.parse(pending) as SequenceData);
      if (hash) hashes.add(hash);
    }
  } catch {
    empty = false;
  }
  try {
    if ((await getDraftHead("construct")) !== null) empty = false;
  } catch {
    empty = false;
  }
  for (const mode of draftModes) {
    try {
      const sequence = (await getDraftHead(mode))?.version?.workspace
        .currentSequence;
      if (!sequence || sequence.steps.length === 0) continue;
      empty = false;
      const hash = await hashOf(sequence);
      if (hash) hashes.add(hash);
    } catch {
      empty = false;
    }
  }
  return { empty, hashes };
}

/** Hand Create a sequence to open, now if it is showing, or on its next look. */
function openInCreate(sequence: SequenceData): boolean {
  try {
    localStorage.setItem(PENDING_EDIT_KEY, JSON.stringify(sequence));
  } catch {
    return false;
  }
  pendingEditSignal.bump();
  return true;
}

async function ownRowHashes(ids: ReadonlySet<string>): Promise<Set<string>> {
  if (ids.size === 0) return new Set();
  const rows = await db.sequences.bulkGet([...ids]);
  const hashes = await Promise.all(
    rows.map((row) => (row ? hashOf(row) : Promise.resolve(null)))
  );
  return new Set(hashes.filter((hash): hash is string => hash !== null));
}

export interface CarryArrivalOutcome {
  /** Placed here: saved on the device, or opened in Create (counted once). */
  readonly arrived: number;
  /** Everything that was not already here, including what found no room. */
  readonly count: number;
  readonly saved: number;
  readonly opened: boolean;
  /** The one handed to Create was also kept as a save. */
  readonly openedSaved: boolean;
  readonly message: string | null;
}

/** The one line, or null when nothing new arrived. */
export function carryLine(
  arrived: number,
  count: number,
  app: string | null
): string | null {
  if (count === 0) return null;
  if (arrived === count) {
    if (arrived === 1) {
      return app
        ? t("carry_arrived_one_from_app", { app })
        : t("carry_arrived_one");
    }
    return app
      ? t("carry_arrived_many_from_app", { app, count: arrived })
      : t("carry_arrived_many", { count: arrived });
  }
  if (arrived === 0) {
    return count === 1
      ? t("carry_arrived_no_room")
      : t("carry_arrived_no_room_many", { count });
  }
  return arrived === 1
    ? t("carry_arrived_partial_one", { saved: arrived, count })
    : t("carry_arrived_partial_other", { saved: arrived, count });
}

/** Dedupe the bundle against what is here, keeping newest-first order. */
async function newItems(
  bundle: CarryBundle,
  here: Set<string>
): Promise<{ item: CarryItem; hash: string | null }[]> {
  const fresh: { item: CarryItem; hash: string | null }[] = [];
  for (const item of bundle.items) {
    const hash = await hashOf(item.sequence);
    if (hash && here.has(hash)) continue;
    if (hash) here.add(hash);
    fresh.push({ item, hash });
  }
  return fresh;
}

/** The guest's saved work, through the app's own navigation. */
function openSavedWork(): void {
  void import("#lib/shared/navigation-coordinator/navigation-coordinator.svelte.js").then(
    ({ handleModuleChange }) => handleModuleChange("browse", "saved")
  );
}

async function arriveAsGuest(
  bundle: CarryBundle
): Promise<CarryArrivalOutcome> {
  await ensureGuestIdentity();
  const uid = authState.effectiveUserId;
  const owned = guestOwnedSequenceIds(uid);
  const savedHashes = await ownRowHashes(owned);
  const create = await readCreateState();
  const here = new Set([...savedHashes, ...create.hashes]);
  const items = await newItems(bundle, here);

  // The open one goes to Create only when Create is truly empty; otherwise it
  // is a save like the rest. An open one that is also a save is opened AND
  // kept, and counts once.
  let canOpen = create.empty;
  let opened = false;
  let arrived = 0;
  let saved = 0;
  let openedSaved = false;
  let noRoom = 0;
  let free = GUEST_SAVE_CAP - owned.size;
  for (const { item } of items) {
    let handed = false;
    if (item.open && canOpen && openInCreate(item.sequence)) {
      opened = true;
      canOpen = false;
      handed = true;
      if (!item.saved) {
        arrived += 1;
        continue;
      }
    }
    if (free <= 0) {
      if (handed) arrived += 1;
      else noRoom += 1;
      continue;
    }
    try {
      const sequence = await hydrated(item.sequence);
      await saveSequenceOnDevice(sequence, { name: nameFor(sequence) });
      saved += 1;
      free -= 1;
      arrived += 1;
      if (handed) openedSaved = true;
    } catch (error) {
      console.warn("[carry] Could not keep a sequence on this device:", error);
      if (handed) arrived += 1;
      else noRoom += 1;
    }
  }
  const count = arrived + noRoom + bundle.leftBehind;
  return {
    arrived,
    count,
    saved,
    opened,
    openedSaved,
    message: items.length === 0 ? null : carryLine(arrived, count, bundle.app),
  };
}

/**
 * The normal save, one at a time, kept private like the work it came from.
 * Skips what is already one of this person's rows (saved by hand meanwhile).
 * Returns the items that did not get saved.
 */
async function saveAllToAccount(
  items: readonly CarryItem[]
): Promise<CarryItem[]> {
  const { getLibrarySaveService } =
    await import("#lib/features/library/get-library-save-service.js");
  const service = getLibrarySaveService();
  const ownHashes = await ownRowHashes(
    getOwnedSequenceIdSet(authState.effectiveUserId)
  );
  const failed: CarryItem[] = [];
  for (const item of items) {
    try {
      const hash = await hashOf(item.sequence);
      if (hash && ownHashes.has(hash)) continue;
      const sequence = await hydrated(item.sequence);
      await service.saveSequence(sequence, {
        name: nameFor(sequence),
        visibility: "private",
        tags: [],
        notes: "",
      });
      if (hash) ownHashes.add(hash);
    } catch (error) {
      // Already in the library counts as saved; the save service said so.
      if ((error as { code?: unknown } | null)?.code === "ALREADY_EXISTS") {
        continue;
      }
      // The save service shows its own message for other failures.
      console.warn("[carry] Save to the account did not complete:", error);
      failed.push(item);
    }
  }
  return failed;
}

/**
 * The full account's line. Nothing is saved until Save, so the line stays
 * until Save or the close button. After Save, one confirmation when every
 * save went through; otherwise the line comes back with Save for the rest.
 */
function showSaveLine(message: string, items: readonly CarryItem[]): void {
  let saving = false;
  showToast({
    type: "info",
    duration: 0,
    message,
    announcement: "polite",
    action: {
      label: t("action_save"),
      onClick: () => {
        if (saving) return;
        saving = true;
        void saveAllToAccount(items).then((failed) => {
          if (failed.length === 0) {
            showToast({
              message: t("create_save_saved_to_your_library"),
              type: "success",
              announcement: "polite",
            });
          } else {
            showSaveLine(message, failed);
          }
        });
      },
    },
  });
}

async function arriveAsFullAccount(
  bundle: CarryBundle
): Promise<CarryArrivalOutcome> {
  const owned = getOwnedSequenceIdSet(authState.effectiveUserId);
  const savedHashes = await ownRowHashes(owned);
  const create = await readCreateState();
  const here = new Set([...savedHashes, ...create.hashes]);
  const items = await newItems(bundle, here);
  if (items.length === 0) {
    return {
      arrived: 0,
      count: 0,
      saved: 0,
      opened: false,
      openedSaved: false,
      message: null,
    };
  }
  const open = items.find(({ item }) => item.open);
  const opened = !!open && create.empty && openInCreate(open.item.sequence);
  const arrived = items.length;
  const count = arrived + bundle.leftBehind;
  const message = carryLine(arrived, count, bundle.app);
  if (message) {
    afterLanding((place) => {
      const plan = planLanding(place, {
        handed: opened,
        handedSaved: false,
        saved: 0,
        fullAccount: true,
      });
      if (plan.move) goToConstruct();
      showSaveLine(
        message,
        items.map(({ item }) => item)
      );
    });
  }
  return {
    arrived,
    count,
    saved: 0,
    opened,
    openedSaved: false,
    message: null,
  };
}

/** An older address only opens the newest, as a shared sequence link does. */
function openOlder(bundle: CarryBundle): void {
  const newest = bundle.items[0];
  if (!newest) return;
  if (!openInCreate(newest.sequence)) return;
  navigationState.setCurrentModule("create");
  navigationState.setActiveTab("construct");
}

/**
 * Act on a carry value taken from the address. Never throws: a broken or
 * unknown payload is ignored quietly.
 */
export async function receiveCarry(
  value: string,
  now: number = Date.now()
): Promise<CarryArrivalOutcome | null> {
  try {
    const bundle = readCarryValue(value, NAMED_IN_APP_BROWSERS);
    if (!bundle) return null;
    if (!isCarryFresh(bundle.stampedAt, now)) {
      openOlder(bundle);
      return null;
    }
    await awaitAuthSettled();
    if (authState.isFullAccount) return await arriveAsFullAccount(bundle);
    const outcome = await arriveAsGuest(bundle);
    const message = outcome.message;
    if (message) {
      afterLanding((place) => {
        const plan = planLanding(place, {
          handed: outcome.opened,
          handedSaved: outcome.openedSaved,
          saved: outcome.saved,
          fullAccount: false,
        });
        if (plan.move) goToConstruct();
        const action =
          plan.button === "saved"
            ? { label: t("tab_browse_saved"), onClick: openSavedWork }
            : plan.button === "open"
              ? { label: t("viewer_ui_open"), onClick: goToConstruct }
              : undefined;
        showToast({
          message,
          type: "info",
          duration: LINE_MS,
          announcement: "polite",
          ...(action && { action }),
        });
      });
    }
    return outcome;
  } catch (error) {
    console.warn("[carry] Arrival could not be read:", error);
    return null;
  }
}
