/**
 * Library Sync Retry
 *
 * A saved sequence's background Firestore sync (LibrarySaveService.syncToFirestore)
 * can fail - offline, a dropped connection, a transient Firestore error. When it
 * does, the sequence stays safe in Dexie but its `syncStatus` is left "pending" or
 * "failed" so the library UI can show a quiet badge instead of an unqualified
 * "Saved!" (see docs/superpowers/specs/active/2026-07-18-onboarding-silent-work-loss.md).
 *
 * This module re-attempts those syncs. Each trigger (browser reconnect, app boot)
 * makes exactly ONE bounded pass over the sequences currently marked pending/failed
 * - no retry loop, no polling timer, no unbounded recursion.
 */

import { FirebaseError } from "firebase/app";
import { db } from "#lib/shared/persistence/database/tka-database.js";
import { getLibraryRepository } from "#lib/shared/library/get-library-repository.js";
import { networkStatusState } from "#lib/shared/offline/state/network-status-state.svelte.js";
import { toast } from "#lib/shared/toast/state/toast-state.svelte.js";
import { LibraryError } from "#lib/shared/library/domain/library-error.js";
import { IncompleteWordError } from "#lib/shared/foundation/services/word-deriver.js";
import { SequenceNormalizationError } from "#lib/shared/library/services/sequence-persistence-normalizer.js";
import { PublicDuplicateError } from "#lib/shared/library/services/public-sequence-persister.js";
import { ContentModerationError } from "#lib/features/moderation/errors/content-moderation-error.js";
import { isSequenceDeletionIntended } from "#lib/shared/library/services/sequence-persistence-coordinator.js";
import { getOwnedSequenceIdSet } from "#lib/shared/library/services/saved-sequence-ledger.js";
import { authState } from "#lib/shared/auth/state/auth-state.svelte.js";
import { isFullAccountUser } from "#lib/shared/auth/domain/access-tier.js";
import {
  isPublishPermissionDenied,
  PUBLISH_PERMISSION_DENIED,
  shouldRetryBlockedPublish,
} from "#lib/shared/library/services/blocked-publish-policy.js";
import { computeHash } from "#lib/shared/library/services/sequence-content-hasher.js";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";

export type SequenceSyncStatus = "synced" | "pending" | "failed";

/**
 * A typed PERMANENT rejection: retrying cannot succeed until the user changes
 * something, so it must never spin in the background queue (parity-repair
 * spec, section 6). Transient failures (offline, contention) return null and
 * keep the normal retry path.
 */
function permanentPublishRejection(
  error: unknown
): { code: string; message: string | null } | null {
  if (error instanceof IncompleteWordError) {
    return {
      code: error.code,
      message:
        "A saved sequence has unresolved steps and can't publish. Open it to finish them.",
    };
  }
  if (error instanceof SequenceNormalizationError) {
    return {
      code: error.code,
      message:
        "A saved sequence can't be published in its current form. Open it in your library for details.",
    };
  }
  if (error instanceof PublicDuplicateError) {
    return {
      code: error.code,
      message:
        "This exact sequence is already in the community gallery. Your copy stays safe on this device.",
    };
  }
  if (error instanceof ContentModerationError) {
    return {
      code: "CONTENT_MODERATION",
      message: "A saved sequence was flagged by moderation and won't publish.",
    };
  }
  // The publish transaction was refused by the rules: this account cannot
  // write the public copy or content claim (session triage E3: copies whose
  // id or hash another owner holds). The same content fails the same way, so
  // it waits for new content or an explicit save. No toast here: the
  // repository already warned, once per device.
  if (isPublishPermissionDenied(error)) {
    return { code: PUBLISH_PERMISSION_DENIED, message: null };
  }
  // Phase-4 strict rules reject any publish that does not prove the full
  // transaction shape. The current client always produces that shape, so a
  // rules denial on publish means this BUNDLE predates the contract (an old
  // cached SPA) — retrying the same code cannot succeed. The spec's required
  // UX: identify the client-version failure and ask for a reload. Local
  // saves are untouched; an explicit re-save after reload clears the block.
  if (error instanceof FirebaseError && error.code === "permission-denied") {
    return {
      code: "CLIENT_VERSION_REJECTED",
      message:
        "Cloud sync was rejected — this app version is out of date. Reload the page to update; your work is safe on this device.",
    };
  }
  return null;
}

async function contentHashOf(
  sequence: SequenceData
): Promise<string | undefined> {
  try {
    return await computeHash(sequence);
  } catch {
    return undefined;
  }
}

/**
 * Update a single Dexie sequence's local-only syncStatus bookkeeping field.
 * Best-effort: a failure here just means the badge won't update until the
 * next retry pass reconciles it - never lets bookkeeping errors surface to
 * the caller of a save/retry.
 */
export async function markSequenceSyncStatus(
  sequenceId: string,
  status: SequenceSyncStatus
): Promise<void> {
  try {
    await db.sequences.update(sequenceId, { syncStatus: status });
  } catch (dexieError) {
    console.warn(
      "[LibrarySyncRetry] Failed to update sync status:",
      dexieError
    );
  }
}

// Fires at most once per session - a single transient failure never alarms
// the user; only a *retried* sync that fails again does (spec requirement:
// "Toast: only when a sync has failed AND a retry also failed. Max one such
// toast per session.").
let hasShownFailureToast = false;

// Guards against overlapping passes (e.g. reconnect firing while boot's pass
// is still in flight).
let retryInFlight = false;

/**
 * One bounded pass over the sequences the SIGNED-IN ACCOUNT owns locally that
 * are currently marked pending/failed: retry each one's Firestore sync once and
 * update its syncStatus with the outcome. No-ops if a pass is already running or
 * there's nothing to retry.
 *
 * Ownership is not optional here. This pass writes through
 * `repo.saveSequenceWithMetadata`, which resolves its uid from
 * `authState.effectiveUserId` at write time and stamps that uid as the
 * sequence's `ownerId`. Dexie is flat, not uid-scoped, and never cleared on
 * sign-out, so an unfiltered sweep hands whatever rows this browser happens to
 * hold to whoever is signed in NOW. Account A saves offline, signs out, B signs
 * in on the same device — and the next boot or reconnect writes A's sequence
 * into B's library under B's name. Scoping to the per-uid ledger is what keeps
 * this a retry rather than a transfer. See docs/superpowers/reviews/
 * 2026-09-12-guest-save-continuity-audit.md (F5).
 *
 * A row with no ledger entry for the current uid is SKIPPED, not adopted. That
 * deliberately excludes another account's rows and any pre-ledger legacy row —
 * neither is visible in this account's library either (a guest reads Dexie
 * through the same ledger; a full account reads Firestore), so skipping them
 * hides nothing that was showing. Adopting them is the bug.
 *
 * Visibility travels with the row. A recorded intent — public or private — is
 * carried through unchanged, so the public-by-default behaviour of a real user
 * save is preserved end to end. Only a row that recorded NOTHING falls back,
 * and it falls back to private: those rows predate pendingSyncMetadata, so no
 * user ever expressed a visibility for them, and an unattended pass must not
 * manufacture publication intent it cannot evidence.
 */
export async function retryPendingSyncs(): Promise<void> {
  if (retryInFlight) return;
  retryInFlight = true;

  try {
    // Resolved once per pass, before any await, so a sign-out mid-pass cannot
    // retarget rows already selected under the previous identity.
    const ownerUid = authState.effectiveUserId;
    const ownedIds = getOwnedSequenceIdSet(ownerUid);
    if (!ownerUid || ownedIds.size === 0) return;
    // A "local" row is a guest's device-only copy (it came along from an
    // in-app browser), and nothing about it may be written to the cloud while
    // they are a guest. Once the same identity is a full account (a guest who
    // made an account keeps their uid), it syncs like any pending row, so the
    // work comes along with the account.
    const ownerIsFullAccount = isFullAccountUser(
      authState.isAuthenticated,
      authState.isAnonymous
    );

    const candidates = await db.sequences
      .filter(
        (s) =>
          (s.syncStatus === "pending" ||
            s.syncStatus === "failed" ||
            (s.syncStatus === "local" && ownerIsFullAccount)) &&
          // Only rows THIS account recorded as its own.
          ownedIds.has(s.id)
      )
      .toArray();
    // A typed permanent rejection needs a user action, not another attempt:
    // skip until the next explicit save clears the reason. A permission block
    // comes back at most once a day, and only after its content changed.
    const now = Date.now();
    const stale: SequenceData[] = [];
    for (const row of candidates) {
      if (
        await shouldRetryBlockedPublish(row.pendingSyncMetadata, now, () =>
          contentHashOf(row)
        )
      ) {
        stale.push(row);
      }
    }
    if (stale.length === 0) return;

    // The account could have changed while Dexie was read. Writing now would
    // stamp the new uid onto rows selected for the old one.
    if (authState.effectiveUserId !== ownerUid) return;

    const repo = getLibraryRepository();
    // Only a full account can post to the community gallery; firestore.rules
    // refuses a guest's public write. Guest saves are kept private from the
    // start now, but a guest who saved before that (Lupe's visitor replay,
    // 2026-11-15) still holds a row recorded "public", and replaying it as
    // public would raise the same "Couldn't publish" box on the next boot. A
    // guest's retry writes private; the row keeps its recorded intent.
    const canPublish = isFullAccountUser(
      authState.isAuthenticated,
      authState.isAnonymous
    );

    for (const sequence of stale) {
      if (isSequenceDeletionIntended(sequence.id)) continue;
      // Each write awaits, so the account can change between rows. Stop the
      // pass rather than finish it under a different uid.
      if (authState.effectiveUserId !== ownerUid) return;
      const wasAlreadyFailed = sequence.syncStatus === "failed";
      try {
        await repo.saveSequenceWithMetadata(sequence, {
          name: sequence.name,
          displayName: sequence.displayName,
          // Private when the row recorded NO intent. Every save made through
          // LibrarySaveService stamps pendingSyncMetadata, so a row without it
          // predates that field — nobody ever expressed a visibility for it.
          // Public-by-default is a rule about what a USER's save means; this is
          // an unattended background pass with no user in the loop, and
          // inventing publication intent it cannot evidence is not the same
          // decision. A recorded "public" still syncs public for a full
          // account, so no expressed intent is downgraded; only the unknowable
          // case changes, and it changes to the recoverable side.
          visibility: canPublish
            ? (sequence.pendingSyncMetadata?.visibility ?? "private")
            : "private",
          tags: [...sequence.tags],
          notes: sequence.pendingSyncMetadata?.notes ?? "",
          thumbnailUrl: sequence.thumbnails[0],
          // A copy of another creator's sequence stays a credited copy.
          ...(sequence.pendingSyncMetadata?.copyOf && {
            copyOf: sequence.pendingSyncMetadata.copyOf,
          }),
          // Identity fence, re-checked inside the repository AFTER it resolves
          // the uid it is about to stamp. The ownership filter above selected
          // this row for `ownerUid`; the guard before the loop is only a cheap
          // early exit. Between that guard and the actual write the repository
          // awaits getFirestoreInstance(), and an account switch in that window
          // would attribute this row to whoever is signed in by then. The
          // repository refuses the write instead.
          expectedOwnerId: ownerUid,
        });
        await markSequenceSyncStatus(sequence.id, "synced");
      } catch (error) {
        if (error instanceof LibraryError && error.code === "ALREADY_EXISTS") {
          // Already safe in Firestore under an existing doc - nothing lost.
          await markSequenceSyncStatus(sequence.id, "synced");
          continue;
        }

        const permanent = permanentPublishRejection(error);
        if (permanent) {
          // Record the typed blocked reason so future passes skip this record,
          // and tell the user ONCE what action is needed. The sequence stays
          // safe in Dexie; nothing was published.
          const blockedHash = await contentHashOf(sequence);
          try {
            await db.sequences.update(sequence.id, {
              syncStatus: "failed",
              pendingSyncMetadata: {
                // Same reasoning as the write above: recording "public" here
                // would hand the next pass an intent nobody expressed.
                visibility:
                  sequence.pendingSyncMetadata?.visibility ?? "private",
                notes: sequence.pendingSyncMetadata?.notes ?? "",
                ...(sequence.pendingSyncMetadata?.copyOf && {
                  copyOf: sequence.pendingSyncMetadata.copyOf,
                }),
                blockedReason: permanent.code,
                // When and on what content, so a permission block can come
                // back after the content changes (blocked-publish-policy).
                blockedAt: Date.now(),
                ...(blockedHash && { blockedContentHash: blockedHash }),
              },
            });
          } catch (dexieError) {
            console.warn(
              "[LibrarySyncRetry] Failed to record blocked reason:",
              dexieError
            );
          }
          if (permanent.message && !hasShownFailureToast) {
            hasShownFailureToast = true;
            toast.info(permanent.message, 6000);
          }
          continue;
        }

        await markSequenceSyncStatus(sequence.id, "failed");
        console.warn("[LibrarySyncRetry] Retry failed for", sequence.id, error);

        if (wasAlreadyFailed && !hasShownFailureToast) {
          hasShownFailureToast = true;
          toast.info(
            "A saved sequence couldn't sync to the cloud. It's safe on this device and we'll keep retrying.",
            6000
          );
        }
      }
    }
  } finally {
    retryInFlight = false;
  }
}

let listenerAttached = false;

/**
 * Wire retry triggers: one pass now (call at app boot) and one more every
 * time the browser regains connectivity. Idempotent - safe to call more than
 * once. Returns an unsubscribe function for the reconnect listener.
 */
export function initLibrarySyncRetry(): () => void {
  void retryPendingSyncs();

  if (listenerAttached || typeof window === "undefined") {
    return () => {};
  }
  listenerAttached = true;

  return networkStatusState.onOnline(() => {
    void retryPendingSyncs();
  });
}
