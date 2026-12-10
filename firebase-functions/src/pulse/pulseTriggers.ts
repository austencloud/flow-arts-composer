/**
 * Pulse triggers — ambient user-activity alerts for admins.
 *
 * Four server-side detection points, all funneling through notifyAdmins()
 * → notification doc → existing onNewNotification → FCM push.
 *
 * Design notes (spec: docs/superpowers/specs/2026-07-09-pulse-activity-system-design.md):
 * - Returning-user detection rides `lastActivityDate` on the user doc (written
 *   exactly once per auth refresh by createOrUpdateUserDocument) instead of an
 *   RTDB presence trigger, which would fire on every interaction and bill
 *   thousands of no-op invocations.
 * - Admin-caused events never notify (no self-noise while Austen tests).
 * - Guests don't trigger "returning" pings; their upgrade to a full account is
 *   the signal that matters.
 */

import {
  onDocumentCreated,
  onDocumentWritten,
} from "firebase-functions/v2/firestore";
import * as admin from "firebase-admin";
import {
  notifyAdmins,
  notifyAdminsScanDigest,
  notifyAdminsVisitDigest,
  isAdminData,
} from "./notifyAdmins";
import { summarizeVisit } from "./visitMessages";
import type { AuthIdentity } from "./pulseIdentity";
import {
  isGuestSession,
  isGuestUpgrade,
  resolveDisplayName,
} from "./pulseIdentity";
import { simplifyRepeatedWord } from "./wordSimplifier";
import { resolveFreshPostHogSessionId } from "./returnSessionContext";

const db = admin.firestore();

/** Coalescing window for QR-scan digests. */
const SCAN_DIGEST_WINDOW_MINUTES = 10;
const SCAN_DIGEST_WINDOW_MS = SCAN_DIGEST_WINDOW_MINUTES * 60 * 1000;

/** unknown → finite number | null (scan lat/lng arrive as number | string | null). */
function toFinite(v: unknown): number | null {
  const n = typeof v === "string" ? Number.parseFloat(v) : (v as number);
  return Number.isFinite(n) ? (n as number) : null;
}

/** Non-empty string | null. */
function strOrNull(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

/** Coalescing window for site-visit digests — same rhythm as QR scans. */
const VISIT_DIGEST_WINDOW_MINUTES = 10;
const VISIT_DIGEST_WINDOW_MS = VISIT_DIGEST_WINDOW_MINUTES * 60 * 1000;

/** Minimum gap between "user is back" pings for the same user. */
const RETURN_THROTTLE_MS = 6 * 60 * 60 * 1000;

/**
 * Per-owner field for "new content" pings in pulseState/{userId}. Its own
 * field: sharing lastReturnNotifiedAt would let a save silence the next
 * "is back" ping.
 */
const CONTENT_STATE_FIELD = "lastContentNotifiedAt";

/**
 * Per-owner window for "new content" pings. Shorter than the 6-hour "is back"
 * window so a member who saves several things in an evening still pages the
 * admins a few times (a product default, flagged for Austen).
 */
const CONTENT_THROTTLE_MS = 30 * 60 * 1000;

/**
 * One shared window for every guest's content pings together. A script can
 * mint a fresh guest per save, so the per-owner throttle alone stops nothing;
 * this caps guest content pings at one per window. A flood can delay a real
 * guest's ping (its document still lands).
 */
const GUEST_CONTENT_WINDOW_MS = 5 * 60 * 1000;
const GUEST_CONTENT_STATE_DOC = "_guestContent";

/**
 * Software-list submissions carry no user id, so one global window of their
 * own. The submissions themselves still land in the admin list.
 */
const SOFTWARE_SUBMISSION_WINDOW_MS = 30 * 60 * 1000;
const SOFTWARE_SUBMISSION_STATE_DOC = "_softwareSubmissions";

/** Longest name or title a push quotes; caller-chosen text beyond it is cut. */
const MAX_PUSH_TEXT = 80;

/** Trim caller-chosen text for a push line. */
function capPushText(value: string): string {
  const flat = value.replace(/\s+/g, " ").trim();
  return flat.length > MAX_PUSH_TEXT ? `${flat.slice(0, MAX_PUSH_TEXT - 1)}…` : flat;
}

/**
 * The throttle every repeatable ping uses: true means notify now (and the slot
 * is taken), false means a ping of this kind went out for this key inside the
 * window. A transaction, so runs started together (a batch of saves, a burst
 * of form posts) cannot all read the old stamp and all pass: Firestore retries
 * the losers, which then see the winner's stamp.
 */
async function claimPulseSlot(
  stateDocId: string,
  field: string,
  windowMs: number
): Promise<boolean> {
  const stateRef = db.collection("pulseState").doc(stateDocId);
  return db.runTransaction(async (tx) => {
    const state = await tx.get(stateRef);
    const lastNotified = toMillis(state.data()?.[field]);
    if (lastNotified && Date.now() - lastNotified < windowMs) return false;
    tx.set(stateRef, { [field]: admin.firestore.Timestamp.now() }, { merge: true });
    return true;
  });
}

/**
 * May this owner's new content page an admin now? A guest first has to win
 * the shared guest window, and only then takes their own slot, so a guest who
 * loses the shared window keeps their own slot for a later save.
 */
async function claimContentSlot(userId: string, isGuest: boolean): Promise<boolean> {
  if (
    isGuest &&
    !(await claimPulseSlot(GUEST_CONTENT_STATE_DOC, "lastNotifiedAt", GUEST_CONTENT_WINDOW_MS))
  ) {
    return false;
  }
  return claimPulseSlot(userId, CONTENT_STATE_FIELD, CONTENT_THROTTLE_MS);
}

/** Firestore Timestamp | ISO string | undefined → epoch millis. */
function toMillis(v: unknown): number | null {
  if (!v) return null;
  const maybeTs = v as { toMillis?: () => number };
  if (typeof maybeTs.toMillis === "function") return maybeTs.toMillis();
  if (typeof v === "string") {
    const t = Date.parse(v);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/**
 * The auth record behind a user doc, or null when the lookup fails. Auth is the
 * authority on guest-ness because the doc's `isAnonymous` flag is only written
 * by createOrUpdateUserDocument — other client paths mint the doc without it
 * (see pulseIdentity.ts).
 */
async function lookupIdentity(userId: string): Promise<AuthIdentity | null> {
  try {
    const user = await admin.auth().getUser(userId);
    return {
      email: user.email ?? null,
      displayName: user.displayName ?? null,
      isAnonymous: user.providerData.length === 0 && !user.email,
    };
  } catch {
    return null;
  }
}

async function lookupReturnSessionId(
  userId: string,
  activityTimestampMs: number
): Promise<string | null> {
  try {
    const profile = await db.doc(`userPrivateProfiles/${userId}`).get();
    return resolveFreshPostHogSessionId(profile.data(), activityTimestampMs);
  } catch {
    // Replay context enriches the notification, but a transient private-profile
    // read must not suppress the returning-user alert itself.
    return null;
  }
}

/**
 * Same lookup for a signup, with one retry.
 *
 * The client writes the public user doc first and the private profile (which
 * carries the PostHog session id) immediately after, so this trigger regularly
 * fires while that second write is still in flight. One short re-read is the
 * difference between a signup notification that opens the replay and one that
 * only opens the session list.
 */
async function lookupSignupSessionId(
  userId: string,
  activityTimestampMs: number
): Promise<string | null> {
  const first = await lookupReturnSessionId(userId, activityTimestampMs);
  if (first) return first;
  await new Promise((resolve) => setTimeout(resolve, 2000));
  return lookupReturnSessionId(userId, activityTimestampMs);
}

/**
 * Signups, guest→full upgrades, and returning users — one trigger, three
 * signals, all derived from writes createOrUpdateUserDocument already makes.
 */
export const pulseUserActivity = onDocumentWritten(
  "users/{userId}",
  async (event) => {
    const { userId } = event.params;
    const before = event.data?.before?.exists ? event.data.before.data() : null;
    const after = event.data?.after?.exists ? event.data.after.data() : null;
    if (!after) return; // deletion — not a Pulse event

    // (a) New full-account doc = signup.
    if (!before) {
      // Guest provisioning ≠ signup. Ask auth rather than the doc: a guest's
      // first library save mints this doc with only sequenceCount +
      // lastActivityDate, and that identity-less doc used to page an admin as
      // "New user signed up: Someone".
      const identity = await lookupIdentity(userId);
      if (isGuestSession(identity, after)) return;
      const name = capPushText(resolveDisplayName(after, identity));
      const email = identity?.email ?? null;
      const signupTs =
        toMillis(after.lastActivityDate) ??
        event.data?.after?.createTime?.toMillis() ??
        Date.now();
      const postHogSessionId = await lookupSignupSessionId(userId, signupTs);
      await notifyAdmins({
        type: "admin-new-user-signup",
        message: email
          ? `New user signed up: ${name} (${email})`
          : `New user signed up: ${name}`,
        fromUserId: userId,
        fromUserName: name,
        data: {
          newUserId: userId,
          newUserEmail: email,
          newUserDisplayName: name,
          ...(postHogSessionId ? { postHogSessionId } : {}),
        },
      });
      return;
    }

    // (b) Guest → full account upgrade.
    if (isGuestUpgrade(before, after)) {
      const identity = await lookupIdentity(userId);
      const name = capPushText(resolveDisplayName(after, identity));
      const email = identity?.email ?? null;
      const upgradeTs =
        toMillis(after.lastActivityDate) ??
        event.data?.after?.updateTime?.toMillis() ??
        Date.now();
      const postHogSessionId = await lookupSignupSessionId(userId, upgradeTs);
      await notifyAdmins({
        type: "admin-new-user-signup",
        message: email
          ? `Guest upgraded to a full account: ${name} (${email})`
          : `Guest upgraded to a full account: ${name}`,
        fromUserId: userId,
        fromUserName: name,
        data: {
          newUserId: userId,
          newUserEmail: email,
          newUserDisplayName: name,
          ...(postHogSessionId ? { postHogSessionId } : {}),
        },
      });
      return;
    }

    // (c) Returning user — lastActivityDate advanced (one write per session).
    if (after.isAnonymous === true) return;
    if (isAdminData(after)) return;
    const beforeTs = toMillis(before.lastActivityDate);
    const afterTs = toMillis(after.lastActivityDate);
    if (!afterTs || afterTs === beforeTs) return; // not a session-start write

    // Guests don't get "is back" pings. The doc check above catches every doc
    // createOrUpdateUserDocument wrote; this catches the identity-less ones,
    // whose every library save bumps lastActivityDate. One auth read per
    // session-start write, not per write.
    const identity = await lookupIdentity(userId);
    if (isGuestSession(identity, after)) return;

    // Fresh accounts already pinged via (a)/(b). An identity-less doc has no
    // createdAt, so fall back to when Firestore created it.
    const createdTs =
      toMillis(after.createdAt) ??
      event.data?.after?.createTime?.toMillis() ??
      null;
    if (createdTs && afterTs - createdTs < RETURN_THROTTLE_MS) return;

    const name = capPushText(resolveDisplayName(after, identity));

    // Per-user throttle.
    if (!(await claimPulseSlot(userId, "lastReturnNotifiedAt", RETURN_THROTTLE_MS))) return;

    const postHogSessionId = await lookupReturnSessionId(userId, afterTs);

    await notifyAdmins({
      type: "admin-user-returned",
      message: `${name} is back in the app`,
      fromUserId: userId,
      fromUserName: name,
      data: {
        returnedUserId: userId,
        ...(postHogSessionId ? { postHogSessionId } : {}),
      },
    });
  }
);

/**
 * QR scans — fires for fully anonymous scanners too (the client on the bare
 * /q route has no auth and could never have written an admin notification).
 */
export const pulseScanActivity = onDocumentCreated(
  "shortcodes/{code}/scanEvents/{eventId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const scan = snap.data();
    const { code } = event.params;

    // Resolve the scanner's identity: an admin scanning their own cards is not
    // news (volume = "all except your own"), and a signed-in non-admin gets
    // named attribution in the message.
    let scannerName: string | null = null;
    if (scan.userId) {
      const scanner = await db
        .collection("users")
        .doc(scan.userId as string)
        .get();
      const sd = scanner.data();
      if (isAdminData(sd)) return; // own-scan — suppressed
      // null stays meaningful here: it means unattributed, and the digest
      // message reads differently for it. So resolve a name the identity-aware
      // way but keep null when nothing identifies the scanner.
      const identity = await lookupIdentity(scan.userId as string);
      scannerName =
        (sd?.displayName as string) ||
        (sd?.username as string) ||
        identity?.displayName ||
        (isGuestSession(identity, sd) ? "A guest" : null);
      if (scannerName) scannerName = capPushText(scannerName);
    }

    const parent = await db.collection("shortcodes").doc(code).get();
    const p = parent.data() ?? {};
    const rawLabel = (p.sequenceName as string) || (p.word as string) || code;
    // LOOP words repeat by construction — always show the smallest form.
    const label = capPushText(simplifyRepeatedWord(rawLabel));

    await notifyAdminsScanDigest({
      code,
      label,
      scannerName,
      fromUserId: (scan.userId as string | null) ?? null,
      city: strOrNull(scan.city),
      country: strOrNull(scan.country),
      lat: toFinite(scan.lat),
      lng: toFinite(scan.lng),
      windowMs: SCAN_DIGEST_WINDOW_MS,
      windowMinutes: SCAN_DIGEST_WINDOW_MINUTES,
      now: Date.now(),
    });
  }
);

/** A user saved a sequence to their library. */
export const pulseSequenceCreated = onDocumentCreated(
  "users/{userId}/sequences/{sequenceId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const { userId, sequenceId } = event.params;
    const seq = snap.data();

    const owner = await db.collection("users").doc(userId).get();
    const o = owner.data();
    if (isAdminData(o)) return;

    // A guest saving a sequence is real news — just name them honestly. The
    // owner doc may carry no identity at all (see pulseIdentity.ts), which is
    // how this ping used to read "Someone saved ...". Throttled per owner, and
    // guests also share one window (claimContentSlot).
    const identity = await lookupIdentity(userId);
    if (!(await claimContentSlot(userId, isGuestSession(identity, o)))) return;

    const name = capPushText(resolveDisplayName(o, identity));
    const word = capPushText(
      (seq.word as string) ||
        (seq.name as string) ||
        (seq.title as string) ||
        "a sequence"
    );

    await notifyAdmins({
      type: "admin-content-created",
      message: `${name} saved "${word}"`,
      fromUserId: userId,
      fromUserName: name,
      data: { contentType: "sequence", sequenceId, word },
    });
  }
);

/** A user created a collection (system_favorites provisioning excluded). */
export const pulseCollectionCreated = onDocumentCreated(
  "users/{userId}/collections/{collectionId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const { userId, collectionId } = event.params;
    if (collectionId === "system_favorites") return;
    const col = snap.data();

    const owner = await db.collection("users").doc(userId).get();
    const o = owner.data();
    if (isAdminData(o)) return;

    // Same throttles as pulseSequenceCreated.
    const identity = await lookupIdentity(userId);
    if (!(await claimContentSlot(userId, isGuestSession(identity, o)))) return;

    const name = capPushText(resolveDisplayName(o, identity));
    const colName = capPushText(
      (col.name as string) || (col.title as string) || "a collection"
    );
    const kind = col.kind === "smart" ? "smart collection" : "collection";

    await notifyAdmins({
      type: "admin-content-created",
      message: `${name} created ${kind} "${colName}"`,
      fromUserId: userId,
      fromUserName: name,
      data: {
        contentType: "collection",
        collectionId,
        collectionName: colName,
      },
    });
  }
);

/** A visitor submitted a tool for the /roots/software lineage list. */
export const pulseSoftwareSubmission = onDocumentCreated(
  "software_submissions/{submissionId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const sub = snap.data();
    const name = capPushText((sub.name as string) || "an unnamed tool");

    // The submitted link stays out of the push (a stranger chose it, and a tap
    // on a notification should never open it); it is read in the admin list.
    // One push per window for all submissions together.
    if (
      !(await claimPulseSlot(
        SOFTWARE_SUBMISSION_STATE_DOC,
        "lastNotifiedAt",
        SOFTWARE_SUBMISSION_WINDOW_MS
      ))
    ) {
      return;
    }

    await notifyAdmins({
      type: "admin-software-submission",
      message: `Software list submission: "${name}"`,
      data: {
        submissionId: event.params.submissionId,
        toolName: name,
      },
    });
  }
);

/**
 * A visitor without an account opened the site. The /api/visit endpoint
 * already dropped bots, local and preview copies, Austen's own devices, and
 * signed-in members (who get "is back" pings instead); this only words it.
 */
export const pulseSiteVisit = onDocumentCreated(
  "siteVisits/{visitId}",
  async (event) => {
    const snap = event.data;
    if (!snap) return;
    const v = snap.data();
    const visitNumber = toFinite(v.visitNumber);

    const visit = summarizeVisit(
      {
        city: strOrNull(v.city),
        region: strOrNull(v.region),
        country: strOrNull(v.country),
        referrerHost: strOrNull(v.referrerHost),
        utmSource: strOrNull(v.utmSource),
        utmMedium: strOrNull(v.utmMedium),
        utmCampaign: strOrNull(v.utmCampaign),
        userAgent: strOrNull(v.userAgent) ?? "",
        landingPath: strOrNull(v.landingPath) ?? "/",
        visitNumber: visitNumber && visitNumber > 0 ? visitNumber : 1,
      },
      strOrNull(v.postHogSessionId)
    );

    await notifyAdminsVisitDigest({
      visit,
      windowMs: VISIT_DIGEST_WINDOW_MS,
      windowMinutes: VISIT_DIGEST_WINDOW_MINUTES,
      now: Date.now(),
    });
  }
);
