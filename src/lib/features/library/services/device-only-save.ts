/**
 * Keep a guest's sequence on this device only.
 *
 * `LibrarySaveService.saveSequence` is the save a person asks for: it writes
 * the local row, then the cloud record, a thumbnail upload, picture-cell
 * warming and artifact extraction. A sequence that came along from an in-app
 * browser (see `shared/carry`) was not saved here by the person, and nothing
 * about it may be stored on our side, so this writes only the two things that
 * make it the guest's: the Dexie row and the ledger entry.
 *
 * The row is marked `syncStatus: "local"`. The background retry
 * (`library-sync-retry.ts`) takes only "pending" and "failed" rows while the
 * owner is a guest, so it never sends this one; once the same identity is a
 * full account it syncs, and a guest who signs into an existing account brings
 * it along through the ledger (`anonymous-upgrade.captureAnonymousDrafts`).
 * The library shows no sync badge for it.
 */

import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";
import { db } from "#lib/shared/persistence/database/tka-database.js";
import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
import { isFullAccountUser } from "#lib/shared/auth/domain/access-tier.js";
import { GUEST_SAVE_CAP } from "#lib/shared/auth/domain/guest-access-config.js";
import { LibraryError } from "#lib/shared/library/domain/library-error.js";
import {
  isEmptySequence,
  withCanonicalStepCount,
} from "#lib/shared/library/domain/sequence-min-length.js";
import {
  getOwnedSequenceIdSet,
  getUnownedSequenceIds,
  recordSavedSequenceId,
  recordUnownedSequenceId,
} from "#lib/shared/library/services/saved-sequence-ledger.js";
import { clearSequenceDeletionIntent } from "#lib/shared/library/services/sequence-persistence-coordinator.js";
import { notifyLibrarySequenceAdded } from "#lib/shared/library/library-events.js";

/**
 * The ids this guest owns on this device: their ledger, or, while no identity
 * could be made, the saves parked for the next one.
 */
export function guestOwnedSequenceIds(
  uid: string | null | undefined
): ReadonlySet<string> {
  return uid ? getOwnedSequenceIdSet(uid) : new Set(getUnownedSequenceIds());
}

/**
 * Write `sequence` as a new guest save on this device: always a new id, never
 * over an existing row. Counts against `GUEST_SAVE_CAP` like any guest save.
 * Throws GUEST_CAP when the guest has no free place, INVALID_DATA for an empty
 * sequence, and refuses a full account (its saves belong in the cloud).
 */
export async function saveSequenceOnDevice(
  sequence: SequenceData,
  options: { name: string }
): Promise<{ sequenceId: string }> {
  if (isEmptySequence(sequence)) {
    throw new LibraryError(
      "Nothing to save — this sequence has no steps.",
      "INVALID_DATA",
      sequence.id
    );
  }
  // One snapshot of who is saving, read before any await (the same rule the
  // save service follows).
  const uid = authState.effectiveUserId;
  if (isFullAccountUser(authState.isAuthenticated, authState.isAnonymous)) {
    throw new LibraryError(
      "A full account saves through the library, not on this device only.",
      "INVALID_DATA",
      sequence.id
    );
  }
  if (guestOwnedSequenceIds(uid).size >= GUEST_SAVE_CAP) {
    throw new LibraryError(
      `Guest save limit reached (${GUEST_SAVE_CAP}).`,
      "GUEST_CAP",
      sequence.id
    );
  }

  const id = crypto.randomUUID();
  const row = withCanonicalStepCount({
    ...sequence,
    id,
    name: options.name,
    displayName: undefined,
    tags: [],
    thumbnails: [],
    isFavorite: false,
    dateAdded: new Date(),
    syncStatus: "local",
    pendingSyncMetadata: { visibility: "private", notes: "" },
  });
  // JSON round-trip, as the save service does: only plain data goes in.
  const cloneable = JSON.parse(JSON.stringify(row)) as SequenceData;
  await db.sequences.add(cloneable);
  clearSequenceDeletionIntent(id);
  if (uid) {
    recordSavedSequenceId(uid, id);
  } else {
    recordUnownedSequenceId(id);
  }
  notifyLibrarySequenceAdded(row);
  return { sequenceId: id };
}
