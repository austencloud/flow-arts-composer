/**
 * The in-app browser's side of the carry (see `shared/carry/carry-param.ts`).
 *
 * Inside Facebook's or Instagram's browser, a guest's page address carries
 * their own saved sequences and the one open in Create, so whichever way they
 * leave for a normal browser, the work goes along. This is the one owner of
 * that address part. It writes it:
 *
 * - after a save or any change to the library (a Dexie live query),
 * - after an edit to the open sequence (Create's draft, about a second later),
 * - after a page change inside the app,
 * - every five minutes while the page is showing, so the stamp stays fresh.
 *
 * Every write replaces the current history entry; none adds one. When another
 * writer rebuilds the query from an older address, the next navigation puts
 * the carry back. A full account never carries: its work is in the cloud.
 *
 * Loaded lazily by `carry-boot.ts`, and only inside an in-app browser.
 */

import { liveQuery, type Subscription } from "dexie";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { db } from "#lib/shared/persistence/database/tka-database.js";
import { UserWorkType } from "#lib/shared/persistence/domain/enums/user-work-type.js";
import {
  authState,
  awaitAuthSettled,
} from "#lib/shared/auth/state/auth-state.svelte.js";
import { computeHash } from "#lib/shared/library/services/sequence-content-hasher.js";
import { mutateCurrentUrl } from "#lib/shared/navigation/services/url-state.js";
import { buildCarryValue, type CarryItem } from "#lib/shared/carry/carry-codec.js";
import {
  CARRY_PARAM,
  markCarryHeld,
  onCarryNavigation,
} from "#lib/shared/carry/carry-param.js";
import { guestOwnedSequenceIds } from "#lib/features/library/services/device-only-save.js";
import { getDraftHead } from "#lib/features/create/shared/services/draft-storage.js";
import { draftModes } from "#lib/features/create/shared/state/create-module/draft-recovery-controller.svelte.js";

const EDIT_SETTLE_MS = 1000;
const REFRESH_MS = 5 * 60_000;

async function hashOf(sequence: SequenceData): Promise<string | null> {
  try {
    return await computeHash(sequence);
  } catch {
    return null;
  }
}

/** The sequence open in Create: the most recently written draft with steps. */
async function openSequence(): Promise<SequenceData | null> {
  let newest: { at: number; sequence: SequenceData } | null = null;
  for (const mode of draftModes) {
    try {
      const version = (await getDraftHead(mode))?.version;
      const sequence = version?.workspace.currentSequence;
      if (!version || !sequence || sequence.steps.length === 0) continue;
      if (!newest || version.savedAt > newest.at) {
        newest = { at: version.savedAt, sequence };
      }
    } catch {
      // A damaged draft is not carried.
    }
  }
  return newest?.sequence ?? null;
}

/**
 * The guest's own saves, newest first, and the open one first of all. When
 * the open one is one of the saves, that save goes first, marked open and
 * saved, and is sent once.
 */
export async function collectCarryItems(
  uid: string | null
): Promise<CarryItem[]> {
  const ids = [...guestOwnedSequenceIds(uid)];
  const rows = (await db.sequences.bulkGet(ids)).filter(
    (row): row is SequenceData => !!row && row.steps.length > 0
  );
  rows.sort(
    (a, b) =>
      new Date(b.dateAdded ?? 0).getTime() - new Date(a.dateAdded ?? 0).getTime()
  );
  const items: CarryItem[] = rows.map((sequence) => ({ sequence }));
  const open = await openSequence();
  if (!open) return items;
  const openHash = await hashOf(open);
  const rowHashes = await Promise.all(rows.map(hashOf));
  const savedIndex = openHash ? rowHashes.indexOf(openHash) : -1;
  if (savedIndex === -1) {
    items.unshift({ sequence: open, open: true });
    return items;
  }
  const [save] = items.splice(savedIndex, 1);
  items.unshift({ sequence: save!.sequence, open: true, saved: true });
  return items;
}

function currentCarry(): string | null {
  try {
    return new URL(window.location.href).searchParams.get(CARRY_PARAM);
  } catch {
    return null;
  }
}

function writeCarry(value: string | null): void {
  if (currentCarry() === value) return;
  if (value !== null) markCarryHeld();
  mutateCurrentUrl((url) => {
    if (value === null) url.searchParams.delete(CARRY_PARAM);
    else url.searchParams.set(CARRY_PARAM, value);
  });
}

/**
 * Start keeping the address right. `app` is the in-app browser's name when
 * the detector knows it. Returns a stop function.
 */
export function startCarrySender(app: string | null): () => void {
  let stopped = false;
  let desired: string | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let building = false;
  let again = false;
  let subscription: Subscription | null = null;

  const rebuild = async (): Promise<void> => {
    if (building) {
      again = true;
      return;
    }
    building = true;
    try {
      await awaitAuthSettled();
      if (stopped) return;
      if (authState.isFullAccount) {
        desired = null;
      } else {
        const items = await collectCarryItems(authState.effectiveUserId);
        const built = await buildCarryValue(items, {
          now: Date.now(),
          ...(app && { app }),
        });
        desired = built.value;
      }
      if (!stopped) writeCarry(desired);
    } catch (error) {
      console.warn("[carry] Could not write the address:", error);
    } finally {
      building = false;
      if (again && !stopped) {
        again = false;
        void rebuild();
      }
    }
  };

  const schedule = (delay: number) => {
    if (stopped) return;
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      void rebuild();
    }, delay);
  };

  // Saves, deletes and Create's drafts all land in these two tables.
  subscription = liveQuery(async () => {
    const saved = await db.sequences.toCollection().primaryKeys();
    const drafts = await db.userWork
      .where("type")
      .equals(UserWorkType.SEQUENCE_DRAFT)
      .toArray();
    return `${saved.join(",")}|${drafts
      .map((row) => new Date(row.lastModified).getTime())
      .join(",")}`;
  }).subscribe({
    next: () => schedule(EDIT_SETTLE_MS),
    error: (error) => console.warn("[carry] Live query stopped:", error),
  });

  onCarryNavigation((shallow) => {
    if (stopped) return;
    if (!shallow) {
      // A real page change: the query may have been rebuilt from an older
      // address. Put the carry back now, then rebuild it.
      writeCarry(desired);
      schedule(0);
      return;
    }
    // Another shallow writer may have dropped it.
    if (currentCarry() !== desired) writeCarry(desired);
  });

  const interval = setInterval(() => {
    if (document.visibilityState === "visible") schedule(0);
  }, REFRESH_MS);
  const onVisibility = () => {
    if (document.visibilityState === "visible") schedule(0);
  };
  document.addEventListener("visibilitychange", onVisibility);

  schedule(0);

  return () => {
    stopped = true;
    if (timer) clearTimeout(timer);
    clearInterval(interval);
    document.removeEventListener("visibilitychange", onVisibility);
    subscription?.unsubscribe();
    onCarryNavigation(null);
  };
}
