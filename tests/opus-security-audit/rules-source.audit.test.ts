/**
 * Offline authorization audit — no emulator required.
 *
 * WHY THIS FILE EXISTS: this cloud session's egress policy denies
 * storage.googleapis.com, dl.google.com and www.gstatic.com (403 at the
 * gateway), so `firebase emulators:exec` cannot download
 * cloud-firestore-emulator-v1.22.0.jar — the JAR that BOTH the Firestore
 * emulator and the Storage rules runtime need. The runtime allow/deny probes
 * live in firestore-authz.audit.test.ts / storage-authz.audit.test.ts and are
 * ready to run wherever that JAR is reachable.
 *
 * What this file measures instead is the shipped rule text itself: for each
 * finding it asserts that the guard is ABSENT from the clause under test and
 * PRESENT on the sibling clause that already does it right. That is a real,
 * deterministic observation of production code — it is not a runtime
 * allow/deny measurement, and the report labels it that way.
 *
 * Read-only audit: firestore.rules and storage.rules are read, never written.
 */
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  isDeviceId,
  validateCardScanIngestRequest,
  PHYSICAL_CARD_SCHEMA_VERSION,
} from "../../src/lib/shared/qr/domain/physical-card";

const ROOT = resolve(__dirname, "../..");
const firestoreRules = readFileSync(resolve(ROOT, "firestore.rules"), "utf8");
const storageRules = readFileSync(resolve(ROOT, "storage.rules"), "utf8");

function exists(relativePath: string): boolean {
  return existsSync(resolve(ROOT, relativePath));
}

/**
 * Return the body of a `match <path> {` block, brace-balanced, so an assertion
 * about "this clause" cannot accidentally read a neighbouring block's text.
 */
function matchBlock(rules: string, matchPath: string): string {
  const header = `match ${matchPath} {`;
  const start = rules.indexOf(header);
  expect(start, `match block not found: ${matchPath}`).toBeGreaterThan(-1);

  let depth = 0;
  let index = start + header.length - 1;
  for (; index < rules.length; index += 1) {
    if (rules[index] === "{") depth += 1;
    else if (rules[index] === "}") {
      depth -= 1;
      if (depth === 0) break;
    }
  }
  return rules.slice(start, index + 1);
}

/** Strip nested `match` sub-blocks so a parent assertion ignores children. */
function withoutNestedMatches(block: string): string {
  const firstBrace = block.indexOf("{");
  const body = block.slice(firstBrace + 1, block.lastIndexOf("}"));
  const out: string[] = [];
  let depth = 0;
  for (const line of body.split("\n")) {
    if (depth === 0 && /^\s*match\s/.test(line)) depth = 1;
    if (depth === 0) out.push(line);
    else {
      depth += (line.match(/\{/g) ?? []).length;
      depth -= (line.match(/\}/g) ?? []).length;
      if (depth <= 1 && /\}/.test(line) && !/\{/.test(line)) depth = 0;
    }
  }
  return out.join("\n");
}

/** The text of one `allow <verbs>: if ...;` clause inside a block. */
function allowClause(block: string, verbs: string): string {
  const pattern = new RegExp(
    `allow\\s+${verbs.replace(/,\s*/g, ",\\s*")}\\s*:([\\s\\S]*?);`,
    "m"
  );
  const found = block.match(pattern);
  expect(found, `allow clause not found: "allow ${verbs}"`).not.toBeNull();
  return found?.[1] ?? "";
}

// ===========================================================================
// SCOPE LIMITATION (raised by independent review, 2026-09-13) — THE REALTIME
// DATABASE WAS NOT AUDITED, AND CANNOT BE FROM SOURCE.
//
// firebase.json declares a database rules file that does not exist in the
// repository. The only RTDB policy under source control is a PARTIAL
// imperative script that pushes rules for three top-level keys, while live
// clients read and write several more. So this audit covers Firestore and
// Storage only; the deployed RTDB policy is unknown from source and was NOT
// resolved by touching production. These probes pin the gap so the report
// cannot overstate its coverage.
// ===========================================================================
describe("SCOPE: the Realtime Database is outside this audit's evidence", () => {
  const rtdbScriptPath = "scripts/update-rtdb-rules.mjs";

  // UPDATED 2026-12-05 (codex/tonight-sana-rooms): database.rules.json now
  // holds the tightened rules from the rooms rules design, tested against the
  // database emulator in tests/integration/database-rules/. Only presence and
  // sync-rooms are open; gallery-sessions and every other path are refused.
  it("firebase.json points at the database rules file, which opens only presence and sync-rooms", () => {
    const firebaseJson = JSON.parse(
      readFileSync(resolve(ROOT, "firebase.json"), "utf8")
    ) as { database?: { rules?: string } };

    expect(firebaseJson.database?.rules).toBe("database.rules.json");
    expect(exists("database.rules.json")).toBe(true);
    const rules = JSON.parse(
      readFileSync(resolve(ROOT, "database.rules.json"), "utf8")
    ) as { rules: Record<string, unknown> };
    expect(rules.rules[".read"]).toBe(false);
    expect(rules.rules[".write"]).toBe(false);
    expect(
      Object.keys(rules.rules)
        .filter((key) => !key.startsWith("."))
        .sort()
    ).toEqual(["presence", "sync-rooms"]);
  });

  it("presence is not readable by every signed-in session", () => {
    const rules = JSON.parse(
      readFileSync(resolve(ROOT, "database.rules.json"), "utf8")
    ) as { rules: { presence: Record<string, unknown> } };
    expect(rules.rules.presence[".read"]).not.toBe("auth != null");
  });

  it("the old imperative rules script is retired and pushes nothing", () => {
    expect(exists(rtdbScriptPath)).toBe(true);
    const script = readFileSync(resolve(ROOT, rtdbScriptPath), "utf8");

    expect(script).not.toContain("firebase-admin");
    expect(script).not.toContain("setRules");
    expect(script).not.toContain("serviceAccountKey.json");
    expect(script).toContain("database.rules.json");
    expect(script).toContain("process.exit(1)");
  });

  it("live clients use RTDB paths the script never covers", () => {
    // Declared in the connect module's own constants file.
    const connectPaths = readFileSync(
      resolve(
        ROOT,
        "src/lib/features/connect/domain/models/connect-constants.ts"
      ),
      "utf8"
    );
    for (const path of [
      "sync-sessions",
      "invites",
      "friends",
      "users",
      "presence",
    ]) {
      expect(connectPaths).toContain(`'${path}'`);
    }

    // And the museum persister writes a per-user subtree.
    const museum = readFileSync(
      resolve(
        ROOT,
        "src/lib/features/museum/scenes/procedural/services/museum-persister.ts"
      ),
      "utf8"
    );
    expect(museum).toContain("museums/${userId}/meta");
    expect(museum).toContain("museums/${userId}/exhibits");

    // The uncovered set: everything above minus what the script pushes.
    const script = readFileSync(resolve(ROOT, rtdbScriptPath), "utf8");
    for (const uncovered of [
      "sync-sessions",
      "invites",
      "friends",
      "museums",
    ]) {
      expect(script).not.toContain(uncovered);
    }
  });

  // UPDATED 2026-12-05 (codex/tonight-sana-rooms): the RTDB probes live in
  // their own emulator suite, not in this audit's files.
  it("RTDB probes live in the database-rules emulator suite, which has an emulator entry", () => {
    for (const file of [
      "tests/opus-security-audit/firestore-authz.audit.test.ts",
      "tests/opus-security-audit/storage-authz.audit.test.ts",
    ]) {
      const contents = readFileSync(resolve(ROOT, file), "utf8");
      expect(contents).not.toContain("firebase/database");
      expect(contents).not.toContain("database:");
    }
    expect(
      exists("tests/integration/database-rules/database.rules.test.ts")
    ).toBe(true);
    const firebaseJson = JSON.parse(
      readFileSync(resolve(ROOT, "firebase.json"), "utf8")
    ) as { emulators?: Record<string, unknown> };
    expect(Object.keys(firebaseJson.emulators ?? {})).toContain("database");
  });
});

// ===========================================================================
// F1 — shared, world-readable render caches in Cloud Storage accept an
// overwrite from ANY authenticated session, anonymous included.
// ===========================================================================
describe("F1: public render caches accept overwrites (storage.rules)", () => {
  // The two thumbnail layouts were closed 2026-12-05 (codex/tonight-sana-rules).
  // Pictograph cells stay open: the verified QR warm path renders and uploads
  // an unknown hash without probing, so it overwrites existing names.
  const overwritable = ["/pictograph-cells/{fileName}"];
  const firstWriterWins = [
    "/thumbnails/{variant}/{propType}/{fileName}",
    "/thumbnails/{propType}/{fileName}",
  ];

  it.each(firstWriterWins)(
    "%s is first-writer-wins with admin-only replace (FIXED)",
    (path) => {
      const block = matchBlock(storageRules, path);
      expect(block).not.toMatch(/allow\s+create\s*,\s*update/);
      expect(allowClause(block, "create")).toContain("resource == null");
      expect(allowClause(block, "update, delete")).toContain(
        "request.auth.token.role == 'admin'"
      );
      expect(allowClause(block, "read")).toContain("true");
    }
  );

  it.each(overwritable)(
    "%s grants `update` to any signed-in caller with no first-writer guard",
    (path) => {
      const block = matchBlock(storageRules, path);
      const clause = allowClause(block, "create, update");

      // The write gate is authentication only — no owner, no admin claim.
      expect(clause).toContain("request.auth != null");
      // No first-writer guard, so an EXISTING object is replaceable.
      expect(clause).not.toContain("resource == null");
      // And no anonymous-provider exclusion, so a guest session qualifies.
      expect(clause).not.toContain("sign_in_provider");
      // The object is world-readable, so the swap reaches every viewer.
      expect(allowClause(block, "read")).toContain("true");
    }
  );

  it("prepared-qrs in the SAME file shows the guard that is missing", () => {
    const block = matchBlock(storageRules, "/prepared-qrs/{fileName}");
    expect(allowClause(block, "create")).toContain("resource == null");
    // ...and it has no `update` in the create clause at all: update is admin.
    expect(allowClause(block, "update, delete")).toContain("admin");
  });

  it("the app reads these caches from a deterministic public URL", () => {
    const reader = readFileSync(
      resolve(ROOT, "src/lib/shared/render/services/pictograph-cloud-cache.ts"),
      "utf8"
    );
    // The key is a content hash, but nothing re-verifies the bytes against it
    // on download — the cache is trusted by construction.
    expect(reader).toContain("pictograph-cells/${hash}.webp");
    expect(reader).not.toMatch(/verifyDigest|recomputeHash|subtle\.digest/);
  });

  it("INTENT: open create is deliberate; the CLIENT believes writes are first-write-wins", () => {
    // The tool page states the open-write policy in so many words, so the
    // `create` permission is policy, not an oversight.
    const tool = readFileSync(
      resolve(ROOT, "src/routes/tools/warm-thumbnails/+page.svelte"),
      "utf8"
    );
    expect(tool).toContain(
      "accept any authenticated writer, anonymous guests included"
    );

    // But the uploader documents the contract as first-write-wins, and the
    // rule never enforces it. That gap is the finding.
    const uploader = readFileSync(
      resolve(ROOT, "src/lib/shared/render/services/pictograph-cloud-cache.ts"),
      "utf8"
    );
    expect(uploader).toContain("First-write-wins, deduped per session");
    expect(
      allowClause(
        matchBlock(storageRules, "/pictograph-cells/{fileName}"),
        "create, update"
      )
    ).not.toContain("resource == null");
  });
});

// ===========================================================================
// F2 — publicHandPaths / publicSoloProps check only the INCOMING ownerId on
// update. publicSequences closed this exact hole on 2026-07-26.
// ===========================================================================
describe("F2: publicHandPaths / publicSoloProps ownership takeover", () => {
  const collections = [
    "/publicHandPaths/{pathId}",
    "/publicSoloProps/{soloPropId}",
  ];

  // FIXED 2026-11-21: create and update are split; update now checks the
  // stored owner and keeps ownerId unchanged.
  it.each(collections)(
    "%s update checks the stored owner and keeps ownerId unchanged",
    (path) => {
      const block = matchBlock(firestoreRules, path);
      expect(block).not.toMatch(/allow\s+create\s*,\s*update/);

      expect(allowClause(block, "create")).toContain(
        "request.resource.data.ownerId == request.auth.uid"
      );
      const update = allowClause(block, "update");
      expect(update).toContain("resource.data.ownerId == request.auth.uid");
      expect(update).toContain(
        "request.resource.data.ownerId == resource.data.ownerId"
      );
      // Delete checks the stored owner as before.
      expect(allowClause(block, "delete")).toContain(
        "resource.data.ownerId == request.auth.uid"
      );
      // And the collection is world-readable, so doc ids are enumerable.
      expect(allowClause(block, "read")).toContain("true");
    }
  );

  it("publicSequences (the fixed sibling) checks BOTH sides on update", () => {
    const block = matchBlock(firestoreRules, "/publicSequences/{sequenceId}");
    const clause = allowClause(block, "update");
    expect(clause).toContain(
      "resource.data.get('ownerId', '') == request.auth.uid"
    );
    expect(clause).toContain(
      "request.resource.data.get('ownerId', '') == request.auth.uid"
    );
  });

  it("the collections are live: the library syncer writes both by content hash", () => {
    const syncer = readFileSync(
      resolve(ROOT, "src/lib/features/library/services/public-index-syncer.ts"),
      "utf8"
    );
    expect(syncer).toContain('collectionPath: "publicHandPaths"');
    expect(syncer).toContain('collectionPath: "publicSoloProps"');
    // docId is the content hash, which is what makes an overwrite a lie.
    expect(syncer).toContain("docId: hp.contentHash");
    expect(syncer).toContain("docId: soloProp.contentHash");
  });

  // CORRECTION (independent review, 2026-09-13). The first draft proposed
  // `request.resource.data.contentHash == soloPropId` as the id/payload
  // binding. It is not one: BOTH sides are attacker-supplied — the field comes
  // from the request body and the id from the document path — so the check
  // only asserts that two chosen values agree. First-writer poisoning (create
  // publicSoloProps/<hash of real content> carrying arbitrary `steps`)
  // survives it untouched.
  it("CORRECTION: an id==field check binds nothing — both sides are caller-supplied", () => {
    const syncer = readFileSync(
      resolve(ROOT, "src/lib/features/library/services/public-index-syncer.ts"),
      "utf8"
    );
    // The hash is a field the writer puts in the body...
    expect(syncer).toContain("contentHash: soloProp.contentHash");
    // ...and the same value is the document id. A rule comparing the two
    // compares the caller against the caller.
    expect(syncer).toContain("docId: soloProp.contentHash");

    // Rules cannot recompute a digest — there is no SHA-256 in the CEL
    // surface — so no rules-only expression can bind the id to `steps`.
    // Anything stronger than takeover prevention has to be a trusted writer.
    expect(firestoreRules).not.toMatch(/\b(sha256|hashing|crypto)\s*\(/i);

    // The documented convergence policy any fix has to reckon with — NOT one
    // the rules-only fix preserves; see the next probe.
    const convergence = syncer.slice(
      syncer.indexOf("// Write all artifacts in parallel"),
      syncer.indexOf("// Write all artifacts in parallel") + 320
    );
    expect(convergence).toContain("{ merge: true }");
    expect(convergence).toContain("merge so we don't overwrite existing");
  });

  // CORRECTION (second independent review, 2026-09-13). The report previously
  // said the rules-only fix "preserves the documented convergence policy for
  // the create path". It does not: `setDoc(..., { merge: true })` against an
  // EXISTING document is evaluated as an `update`, and convergence is by
  // definition the existing-document case. Adding
  // `resource.data.ownerId == request.auth.uid` to `update` therefore denies
  // every honest second publisher. Worse, the denial is invisible.
  it("CORRECTION: the convergence write is a merge, and a denial on it is silent", () => {
    const syncer = readFileSync(
      resolve(ROOT, "src/lib/features/library/services/public-index-syncer.ts"),
      "utf8"
    );

    // Convergence goes through setDoc+merge, so on an existing document the
    // rules engine evaluates `update`, not `create`.
    expect(syncer).toMatch(
      /setDoc\(\s*doc\(firestore, a\.collectionPath, a\.docId\),\s*a\.data,\s*\{ merge: true \}\s*\)/
    );

    // allSettled never rejects, so a per-write permission-denied is absorbed
    // here and never reaches the caller...
    expect(syncer).toContain("await Promise.allSettled(");
    const fanOut = syncer.slice(
      syncer.indexOf("await Promise.allSettled("),
      syncer.indexOf("await Promise.allSettled(") + 400
    );
    expect(fanOut).not.toContain("catch");
    expect(fanOut).not.toContain("console");

    // ...and the call site's own catch only fires if the whole method rejects,
    // which allSettled guarantees it will not. Net effect: a denied artifact
    // write produces no error, no warning, and no user-visible symptom.
    expect(syncer).toMatch(
      /this\.syncArtifactsToPublic\([^)]*\)\.catch\(\s*\(err\)\s*=>/
    );
  });
});

// ===========================================================================
// F3 — scan ingestion moved server-side, but the only actor identity is a
// client-supplied UUID, which is also the dedup key.
// ===========================================================================
describe("F3: scan-count integrity rests on a client-chosen deviceId", () => {
  it("MEASURED: the validator accepts any well-formed UUID as a device identity", () => {
    const forged = [
      "00000000-0000-4000-8000-000000000000",
      "ffffffff-ffff-4fff-bfff-ffffffffffff",
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];
    for (const deviceId of forged) {
      expect(isDeviceId(deviceId)).toBe(true);
      const result = validateCardScanIngestRequest({
        schemaVersion: PHYSICAL_CARD_SCHEMA_VERSION,
        shortCode: "AB12CD",
        physicalCardId: null,
        deviceId,
      });
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.deviceId).toBe(deviceId);
    }
  });

  it("MEASURED: nothing binds the deviceId to a prior session or credential", () => {
    const handler = readFileSync(
      resolve(ROOT, "src/routes/api/physical-cards/scan/+server.ts"),
      "utf8"
    );
    // The per-actor quota is keyed on the hash of that same client value...
    expect(handler).toMatch(/RATE_LIMITS\.CARD_SCAN,\s*"key",\s*deviceHash/);
    // ...and the dedup document id mixes it in, so rotating it mints new events.
    const identity = readFileSync(
      resolve(ROOT, "src/lib/server/physical-cards/scan-event-identity.ts"),
      "utf8"
    );
    expect(identity).toContain("input.deviceHash");
    // No signed attestation, no server-issued device token, no auth requirement.
    expect(handler).not.toMatch(
      /verifyIdToken|requireFirebaseUser|requireFullFirebaseUser/
    );
    // Auth, when present, is optional metadata only.
    expect(handler).toContain("getOptionalFirebaseUser");
  });

  // CORRECTION (independent review, 2026-09-13). This is NOT an authorization
  // bypass. Scanning a QR card is anonymous by design — there is no
  // authenticated identity to impersonate and no permission boundary crossed.
  // It is an anti-abuse / data-integrity weakness on an intentionally open
  // endpoint, and it is ranked and worded that way.
  it("CORRECTION: the endpoint is intentionally anonymous — no authz boundary here", () => {
    const handler = readFileSync(
      resolve(ROOT, "src/routes/api/physical-cards/scan/+server.ts"),
      "utf8"
    );
    // Auth is read opportunistically and never gates the request...
    expect(handler).toContain("getOptionalFirebaseUser");
    expect(handler).toContain("userId: scanner?.uid ?? null");
    // ...so no branch denies an unauthenticated caller.
    expect(handler).not.toMatch(/requireFullFirebaseUser|requireFirebaseUser/);

    // A server-minted device token would NOT fix this on its own: if issuance
    // is itself open, the token rotates exactly as freely as the UUID does.
    // The concrete mitigation is a ceiling keyed on something the attacker
    // cannot mint — the shortCode. Today no such preset exists.
    const rateLimiter = readFileSync(
      resolve(ROOT, "src/lib/server/security/rate-limiter.ts"),
      "utf8"
    );
    expect(rateLimiter).toContain("CARD_SCAN");
    expect(rateLimiter).not.toContain("CARD_SCAN_PER_CODE");
    // The two keys in use are the client UUID's hash and the caller IP.
    expect(handler).toMatch(/RATE_LIMITS\.GENERAL,\s*"ip"/);
  });

  it("geo provenance IS correctly server-only (the part that holds)", () => {
    const handler = readFileSync(
      resolve(ROOT, "src/routes/api/physical-cards/scan/+server.ts"),
      "utf8"
    );
    // Cloudflare's request metadata, with an explicitly empty header bag.
    expect(handler).toContain("parseCloudflareGeo(new Headers(), cf)");
    // Every card fact is read from Firestore, never taken from the body.
    expect(handler).toContain("PHYSICAL_CARD_MASK");
  });

  it("the rules comment claims browsers cannot manufacture these events", () => {
    const block = matchBlock(firestoreRules, "/shortcodes/{code}");
    expect(block).toContain(
      "browsers cannot manufacture\n        // events or spoof geo/device attribution"
    );
    // Client counter writes are indeed closed; the endpoint is the open path.
    expect(allowClause(withoutNestedMatches(block), "update")).toContain(
      "isAdmin()"
    );
  });
});

// ===========================================================================
// F4 — errorTelemetry update carries no auth predicate at all.
// ===========================================================================
// CLOSED 2026-12-05 (codex/tonight-sana-rules) for the report's content:
// update may change only the reporter's recurrence fields, count goes up by
// one, and create has a key allow-list with string caps.
describe("F4: errorTelemetry reports are rewritable by unauthenticated callers", () => {
  const block = matchBlock(firestoreRules, "/errorTelemetry/{docId}");

  it("update still needs no authentication, but only the recurrence fields may change (FIXED)", () => {
    const clause = allowClause(block, "update");
    expect(clause).not.toContain("request.auth");
    expect(clause).toContain(
      "hasOnly(['count', 'lastSeen', 'lastStack', 'lastAdditionalData', 'lastUserId'])"
    );
    expect(clause).toContain(
      "request.resource.data.count == resource.data.count + 1"
    );
  });

  it("create still needs no sign-in, but has a key allow-list and caps (FIXED)", () => {
    const clause = allowClause(block, "create");
    expect(clause.trim()).not.toBe("if true");
    expect(clause).toContain("keys().hasOnly(");
    expect(clause).toContain("request.resource.data.message.size() <= 8000");
  });

  it("read and delete are correctly closed (the part that holds)", () => {
    expect(allowClause(block, "read").trim()).toBe("if false");
    expect(allowClause(block, "delete").trim()).toBe("if false");
  });

  it("doc ids are deterministic, so a stranger can address a specific report", () => {
    const reporter = readFileSync(
      resolve(
        ROOT,
        "src/lib/shared/error/services/error-telemetry-reporter.ts"
      ),
      "utf8"
    );
    expect(reporter).toMatch(/utcDay|toISOString\(\)\.slice/);
  });

  // CORRECTION (independent review, 2026-09-13). The first draft of this
  // report proposed hasOnly(['count','lastSeenAt']). That field set is wrong
  // twice over: there is no `lastSeenAt` (the reporter writes `lastSeen`), and
  // the recurrence payload carries three more fields. Shipping that rule would
  // have broken every recurrence update in production. Pin the REAL payload
  // here so any future proposal is checked against it.
  it("CORRECTION: the real recurrence payload is count + lastSeen + three more", () => {
    const reporter = readFileSync(
      resolve(
        ROOT,
        "src/lib/shared/error/services/error-telemetry-reporter.ts"
      ),
      "utf8"
    );
    const updateCall = reporter.slice(
      reporter.indexOf("await updateDoc(docRef, {"),
      reporter.indexOf("} catch (err) {")
    );

    for (const field of [
      "count: increment(1)",
      "lastSeen: serverTimestamp()",
      "lastStack",
      "lastAdditionalData",
      "lastUserId",
    ]) {
      expect(updateCall).toContain(field);
    }
    // The field the first draft invented does not exist anywhere.
    expect(reporter).not.toContain("lastSeenAt");

    // And the honest consequence: three of the five recurrence fields carry
    // caller-supplied content, so an allowlist that keeps the reporter working
    // still permits a stranger to rewrite stack, context and attributed user.
    // Only `count` and `lastSeen` are constrainable to a monotonic shape.
    for (const attackerControlled of [
      "lastStack",
      "lastAdditionalData",
      "lastUserId",
    ]) {
      expect(updateCall).toContain(attackerControlled);
    }
  });
});

// ===========================================================================
// F5 — a collaborator (or pending invitee) on a private video owns the access
// roster: only creatorId and visibility are frozen for them.
// ===========================================================================
describe("F5: video collaborator rosters are re-shareable by collaborators", () => {
  const block = matchBlock(firestoreRules, "/videos/{videoId}");
  const clause = allowClause(block, "update");

  it("the non-creator branch may rewrite collaboratorIds and pendingInviteUserIds", () => {
    expect(clause).toContain("'collaboratorIds'");
    expect(clause).toContain("'pendingInviteUserIds'");
    // Entry to that branch requires only being on one of those two lists...
    expect(clause).toContain(
      "request.auth.uid in collaboratorIds(resource.data)"
    );
    expect(clause).toContain(
      "request.auth.uid in pendingInviteUserIds(resource.data)"
    );
    // ...and the branch is guarded by hasOnly, not by who may grant access.
    expect(clause).toContain("hasOnly");
  });

  it("read access is granted purely by membership of those same lists", () => {
    const read = allowClause(block, "read");
    expect(read).toContain(
      "request.auth.uid in collaboratorIds(resource.data)"
    );
    expect(read).toContain(
      "request.auth.uid in pendingInviteUserIds(resource.data)"
    );
  });

  it("creatorId and visibility ARE frozen for non-creators (the part that holds)", () => {
    expect(clause).toContain(
      "request.resource.data.creatorId == resource.data.creatorId"
    );
    expect(clause).toContain("hasValidVisibility(request.resource.data)");
    expect(allowClause(block, "delete")).toContain(
      "resource.data.creatorId == request.auth.uid"
    );
  });

  it("collections took the opposite approach: membership goes through a callable", () => {
    // The precedent for the safe fix already exists in this repo: the
    // per-collection grant docs (nested under users/{uid}/collections/{id})
    // are read-only to clients and written only by the callable.
    const shares = matchBlock(firestoreRules, "/shares/{recipientId}");
    expect(allowClause(shares, "create, update, delete").trim()).toBe(
      "if false"
    );
    expect(firestoreRules).toContain(
      "Cross-account grants are written by callable functions"
    );
  });
});

// ===========================================================================
// F6 — shop_waitlist accepts unauthenticated writes with no key allowlist.
// ===========================================================================
describe("F6: shop_waitlist accepts unauthenticated arbitrary documents", () => {
  const block = matchBlock(firestoreRules, "/shop_waitlist/{entryId}");

  // CLOSED 2026-12-05 (codex/tonight-sana-rules) for the shape: a key
  // allow-list of what waitlist.ts sends. Still no auth predicate (policy).
  it("create has no auth predicate but now a field allowlist (FIXED)", () => {
    const clause = allowClause(block, "create");
    expect(clause).not.toContain("request.auth");
    expect(clause).toContain(
      "request.resource.data.keys().hasOnly(['email', 'createdAt', 'source'])"
    );
    expect(clause).toContain("request.resource.data.email is string");
  });

  it("reads and edits stay closed, so this is write amplification not disclosure", () => {
    expect(allowClause(block, "read")).toContain("isAdmin()");
    expect(allowClause(block, "update, delete").trim()).toBe("if false");
  });

  // CORRECTION (independent review, 2026-09-13). The first draft's evidence
  // line claimed "the same write as an ordinary user [is] asserted closed".
  // That was false twice: no probe asserts the authenticated create, and the
  // create clause has NO auth predicate, so an authenticated caller passes on
  // exactly the same terms as a signed-out one. There is no auth boundary here
  // to be closed — open create is the intended policy.
  it("CORRECTION: create is auth-agnostic — a signed-in caller is not more restricted", () => {
    const clause = allowClause(block, "create");
    expect(clause).not.toContain("request.auth");
    expect(clause).not.toContain("isFullUser");
    expect(clause).not.toContain("isAuthenticated");
    // Only the document's shape is constrained; nothing distinguishes callers.
    expect(clause).not.toContain("sign_in_provider");
  });

  // CORRECTION: a hasOnly allowlist bounds each document's SHAPE. It does not
  // bound how many well-formed signups one caller can create, so it is not by
  // itself an answer to write amplification — the rate-limited server route is.
  it("CORRECTION: the sibling's real control is the rate limiter, not the shape check", () => {
    const rateLimiter = readFileSync(
      resolve(ROOT, "src/lib/server/security/rate-limiter.ts"),
      "utf8"
    );
    expect(rateLimiter).toContain("SOFTWARE_SUBMISSION");
    const handler = readFileSync(
      resolve(ROOT, "src/routes/api/software-submissions/+server.ts"),
      "utf8"
    );
    expect(handler).toContain("withRateLimit");
    // shop_waitlist has no such route — the client writes Firestore directly.
    const writer = readFileSync(
      resolve(ROOT, "src/lib/features/store/services/waitlist.ts"),
      "utf8"
    );
    expect(writer).not.toContain("withRateLimit");
    expect(writer).not.toMatch(/fetch\(\s*["'`]\/api\//);
  });

  it("the sibling public-submission surface routes through the rate-limited API", () => {
    // software_submissions took the safe route; shop_waitlist writes direct.
    const sibling = matchBlock(
      firestoreRules,
      "/software_submissions/{entryId}"
    );
    expect(allowClause(sibling, "create, update, delete").trim()).toBe(
      "if false"
    );
    const writer = readFileSync(
      resolve(ROOT, "src/lib/features/store/services/waitlist.ts"),
      "utf8"
    );
    expect(writer).toContain('collection(firestore, "shop_waitlist")');
  });
});

// ===========================================================================
// Lower-severity notes, each asserted so the report's claims are checkable.
// ===========================================================================
describe("notes: lower-severity observations", () => {
  it("N1: /usernames grants read (get AND list) to any session, so it enumerates", () => {
    const block = matchBlock(firestoreRules, "/usernames/{usernameLowercase}");
    const clause = allowClause(block, "read");
    expect(clause).toContain("isAuthenticated()");
    // No get/list split, so an availability check and a full dump are one rule.
    expect(block).not.toContain("allow list:");
    // Contrast: /users splits them and constrains list.
    const users = withoutNestedMatches(
      matchBlock(firestoreRules, "/users/{userId}")
    );
    expect(users).toContain("allow list:");
  });

  it("N2: the Hall of Shame create rule never consults a submission counter", () => {
    const block = matchBlock(firestoreRules, "/hallOfShame/{sequenceId}");
    const clause = allowClause(block, "create");
    expect(clause).not.toContain("hallOfShameRateLimits");
    expect(clause).not.toContain("getAfter");
    // And the counter doc is writable by its own subject.
    const limits = matchBlock(
      firestoreRules,
      "/hallOfShameRateLimits/{limitId}"
    );
    expect(allowClause(limits, "read, create, update")).toContain(
      "limitId.matches(request.auth.uid"
    );
  });

  it("N3: age verification reads a field its own subject may write", () => {
    expect(firestoreRules).toContain(
      "get(/databases/$(database)/documents/userPrivateProfiles/$(request.auth.uid)).data.ageVerifiedAt != null"
    );
    const profiles = matchBlock(
      firestoreRules,
      "/userPrivateProfiles/{userId}"
    );
    const clause = allowClause(profiles, "create, update");
    expect(clause).toContain("isOwner(userId)");
    expect(clause).toContain("'ageVerifiedAt'");
    // No value validation on the field the gate reads.
    expect(clause).not.toContain("ageVerifiedAt is timestamp");
  });

  it("N4: the two rules files disagree on what an admin claim looks like", () => {
    // firestore.rules accepts three claim shapes...
    expect(firestoreRules).toContain("request.auth.token.admin == true");
    expect(firestoreRules).toContain("request.auth.token.isAdmin == true");
    expect(firestoreRules).toContain("request.auth.token.role == 'admin'");

    // ...storage.rules isAdmin() accepts only `role`.
    const helper = storageRules.slice(
      storageRules.indexOf("function isAdmin()"),
      storageRules.indexOf("function isAdmin()") + 200
    );
    expect(helper).toContain("request.auth.token.role == 'admin'");
    expect(helper).not.toContain("token.admin == true");

    // Yet other clauses in the same file DO spell both out — inconsistently.
    expect(storageRules).toContain("request.auth.token.admin == true");
  });

  it("N5: several owner-scoped Storage prefixes carry no size or type cap", () => {
    for (const path of [
      "/ml-training/{userId}/{allPaths=**}",
      "/users/{userId}/recordings/{allPaths=**}",
      "/users/{userId}/audio/{allPaths=**}",
    ]) {
      const clause = allowClause(matchBlock(storageRules, path), "read, write");
      expect(clause).not.toContain("request.resource.size");
      expect(clause).not.toContain("contentType");
    }
    // Contrast: neighbours in the same file do cap.
    expect(
      allowClause(
        matchBlock(storageRules, "/avatars/{userId}/{fileName}"),
        "create, update"
      )
    ).toContain("request.resource.size < 1024 * 1024");
  });

  it("N6: /products is declared twice, so tightening one block is a no-op", () => {
    const declarations =
      firestoreRules.match(/match \/products\/\{productId\}/g) ?? [];
    expect(declarations.length).toBe(2);
  });

  it("N7: spec F1 is closed; spec F5 is still open in current code", () => {
    // Spec F1: the unauthenticated qr-video PUT had no caller and was removed
    // on 2026-12-05 (codex/tonight-sana-site).
    expect(
      existsSync(resolve(ROOT, "src/routes/api/qr-video/[hash]/+server.ts"))
    ).toBe(false);

    // Spec F5: tika/sequence is still rate-limit-only (anon landing demo).
    const tika = readFileSync(
      resolve(ROOT, "src/routes/api/tika/sequence/+server.ts"),
      "utf8"
    );
    expect(tika).toContain("withRateLimit");
    expect(tika).not.toContain("requireFirebaseUser");
  });
});

// ===========================================================================
// Boundaries this audit checked and found sound. Recorded so a future reader
// knows these were examined, not skipped.
// ===========================================================================
describe("verified sound: boundaries that hold in the rule text", () => {
  it("provider tokens and order pricing have no client path", () => {
    for (const path of [
      "/metaPublishConnections/{uid}",
      "/instagramAuthLinks/{linkId}",
      "/instagramDataDeletionRequests/{confirmationCode}",
      "/userAdminMetadata/{userId}",
    ]) {
      expect(
        allowClause(matchBlock(firestoreRules, path), "read, write").trim()
      ).toBe("if false");
    }
    const orders = matchBlock(firestoreRules, "/orders/{orderId}");
    expect(allowClause(orders, "read")).toContain("isAdmin()");
    expect(allowClause(orders, "write")).toContain("false");
  });

  it("the r2 presign callables require auth and derive the key server-side", () => {
    const r2 = readFileSync(
      resolve(ROOT, "firebase-functions/src/r2/index.ts"),
      "utf8"
    );
    // Every exported callable starts from requireAuth.
    const callables = r2.match(/export const r2\w+ = onCall/g) ?? [];
    expect(callables.length).toBeGreaterThanOrEqual(8);
    expect((r2.match(/requireAuth\(request\)/g) ?? []).length).toBe(
      callables.length
    );
    // The object key is built from sanitized parts, never taken verbatim.
    expect(r2).toContain('s.replace(/[^a-zA-Z0-9_\\-\\.]/g, "")');
    expect(r2).toContain("Cannot access objects outside your own path");
  });

  it("shared-collection membership is validated in a callable, not by rules", () => {
    const fn = readFileSync(
      resolve(
        ROOT,
        "firebase-functions/src/collections/collectionCollaboration.ts"
      ),
      "utf8"
    );
    expect(fn).toContain("You can add your own sequences or public sequences.");
    expect(fn).toContain(
      "Publish the sequence before adding it to a public collection."
    );
    expect(fn).toContain(
      "Can edit access is required to change this collection."
    );
  });

  it("private message media stays Admin-SDK-written and participant-scoped", () => {
    const staging = matchBlock(
      storageRules,
      "/message-image-staging/{userId}/{conversationId}/{messageId}/{attachmentId}"
    );
    expect(allowClause(staging, "get, list, update").trim()).toBe("if false");
    const final = matchBlock(
      storageRules,
      "/message-images/{conversationId}/{messageId}/{fileName}"
    );
    expect(allowClause(final, "list, create, update, delete").trim()).toBe(
      "if false"
    );
    expect(allowClause(final, "get")).toContain("isConversationParticipant");
  });

  it("the Storage default is deny-all", () => {
    const fallback = matchBlock(storageRules, "/{allPaths=**}");
    expect(allowClause(fallback, "read, write").trim()).toBe("if false");
  });
});
