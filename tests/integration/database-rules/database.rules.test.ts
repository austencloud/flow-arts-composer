/**
 * Realtime Database rules, run against the database emulator.
 *
 * The cases follow section 4 of the rooms rules design
 * (tka-security days/2026-12-05/rooms-rules-design.md). Payloads are the
 * ones the app really writes:
 * - presence update: src/lib/shared/presence/services/presence-tracker.ts
 *   (schemaVersion, lastSeen, one whole connections/<key> child)
 * - Connect tab flat set (src/lib/features/connect/services/presence-tracker.ts):
 *   online, displayName, lastSeen, currentSessionId?
 * - sync room: src/lib/shared/lan-sync/services/sync-room-broadcaster.ts
 *   (id is <uid>_<sequenceId>)
 *
 * Run:
 *   npx firebase emulators:exec --only database --project demo-tka-rooms \
 *     "npx vitest run --config tests/config/vitest.rules.config.ts tests/integration/database-rules"
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";

// What serverTimestamp() sends over the wire.
const SERVER_TIME = { ".sv": "timestamp" };

let env: RulesTestEnvironment;

beforeAll(async () => {
  env = await initializeTestEnvironment({
    projectId: "demo-tka-rooms",
    database: {
      host: "127.0.0.1",
      port: 9000,
      rules: readFileSync(resolve("database.rules.json"), "utf8"),
    },
  });
});

beforeEach(async () => env.clearDatabase());
afterAll(async () => env?.cleanup());

const signedOut = () => env.unauthenticatedContext().database();
const guest = () =>
  env
    .authenticatedContext("guest", {
      firebase: { sign_in_provider: "anonymous" },
    })
    .database();
const memberA = () => env.authenticatedContext("A").database();
const memberB = () => env.authenticatedContext("B").database();
const adminClaim = () =>
  env.authenticatedContext("admin1", { admin: true }).database();
const adminRole = () =>
  env.authenticatedContext("admin2", { role: "admin" }).database();

function connection(extra: Record<string, unknown> = {}) {
  return {
    online: true,
    activityStatus: "active",
    lastActivity: Date.now(),
    lastSeen: SERVER_TIME,
    currentModule: "create",
    currentTab: null,
    sessionId: "posthog-session-1",
    device: "desktop",
    ...extra,
  };
}

function trackerUpdate(conn: Record<string, unknown> = connection()) {
  return {
    schemaVersion: 2,
    lastSeen: SERVER_TIME,
    "connections/conn1": conn,
  };
}

function room(extra: Record<string, unknown> = {}) {
  return {
    hostUserId: "A",
    hostDisplayName: "Ann",
    hostSessionId: "sess-1",
    sequenceId: "seq1",
    sequenceWord: "ABC",
    createdAt: SERVER_TIME,
    peerJsRoomCode: "tka-abc123",
    ...extra,
  };
}

async function seedPresence(uid: string) {
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx
      .database()
      .ref(`presence/${uid}`)
      .set({
        schemaVersion: 2,
        lastSeen: 1,
        connections: { conn1: { ...connection(), lastSeen: 1 } },
      });
  });
}

describe("presence", () => {
  it("1. the whole list is readable by admins only", async () => {
    await seedPresence("A");
    await assertFails(guest().ref("presence").get());
    await assertFails(memberA().ref("presence").get());
    await assertSucceeds(adminClaim().ref("presence").get());
    await assertSucceeds(adminRole().ref("presence").get());
  });

  it("2. a member reads their own node, not another's; an admin reads any", async () => {
    await seedPresence("A");
    await seedPresence("B");
    await assertSucceeds(memberA().ref("presence/A").get());
    await assertFails(memberA().ref("presence/B").get());
    await assertSucceeds(adminClaim().ref("presence/B").get());
    await assertSucceeds(adminRole().ref("presence/B").get());
  });

  it("3. the tracker's real update is allowed, with and without the optional fields", async () => {
    const db = memberA();
    await assertSucceeds(db.ref("presence/A").update(trackerUpdate()));
    await assertSucceeds(
      db.ref("presence/A").update(
        trackerUpdate(
          connection({
            currentTab: "settings",
            displayName: "Ann",
            email: "ann@example.com",
            photoURL: "https://example.com/ann.png",
            location: { city: "Denver", country: "US", lat: 39.7, lng: -104.9 },
          })
        )
      )
    );
    const stored = (await db.ref("presence/A/connections/conn1").get()).val();
    expect(stored.device).toBe("desktop");
    expect(typeof stored.lastSeen).toBe("number");
  });

  it("4. the sign-out lastSeen update works on an empty node", async () => {
    await assertSucceeds(
      memberA().ref("presence/A").update({ lastSeen: SERVER_TIME })
    );
  });

  it("5. a member removes one connection and the whole node", async () => {
    await seedPresence("A");
    const db = memberA();
    await assertSucceeds(db.ref("presence/A/connections/conn1").remove());
    await assertSucceeds(db.ref("presence/A").remove());
  });

  it("6. the Connect tab's flat set is allowed, with and without currentSessionId", async () => {
    const db = memberA();
    await assertSucceeds(
      db
        .ref("presence/A")
        .set({ online: true, displayName: "Ann", lastSeen: SERVER_TIME })
    );
    await assertSucceeds(
      db.ref("presence/A").set({
        online: true,
        displayName: "Ann",
        lastSeen: SERVER_TIME,
        currentSessionId: "room-1",
      })
    );
  });

  it("7. a member cannot write under another uid; an admin can", async () => {
    await assertFails(memberA().ref("presence/B").update(trackerUpdate()));
    await assertFails(memberA().ref("presence/B/lastSeen").set(SERVER_TIME));
    await assertSucceeds(adminClaim().ref("presence/B").update(trackerUpdate()));
    await assertSucceeds(adminRole().ref("presence/B").update(trackerUpdate()));
  });

  it("8. bad shapes are refused", async () => {
    const node = memberA().ref("presence/A");
    const noDevice = connection();
    delete (noDevice as Record<string, unknown>).device;

    await assertFails(node.update(trackerUpdate(noDevice)));
    await assertFails(
      node.update(trackerUpdate(connection({ device: "toaster" })))
    );
    await assertFails(
      node.update(trackerUpdate(connection({ email: "e".repeat(400) })))
    );
    await assertFails(node.update(trackerUpdate(connection({ extra: 1 }))));
    await assertFails(node.update({ extra: 1 }));
    await assertFails(
      node.update(
        trackerUpdate(
          connection({ location: { city: "X", country: "US", lat: 200, lng: 0 } })
        )
      )
    );
    await assertFails(node.update({ schemaVersion: 3 }));
  });

  it("9. signed out, every presence read and write is refused", async () => {
    await seedPresence("A");
    const db = signedOut();
    await assertFails(db.ref("presence").get());
    await assertFails(db.ref("presence/A").get());
    await assertFails(db.ref("presence/A").update(trackerUpdate()));
    await assertFails(db.ref("presence/A").remove());
  });
});

describe("sync rooms", () => {
  it("10. the host creates its room with the broadcaster's payload, then removes it", async () => {
    const db = memberA();
    await assertSucceeds(db.ref("sync-rooms/A_seq1").set(room()));
    await assertSucceeds(db.ref("sync-rooms/A_seq1").remove());
  });

  it("11. a guest can list rooms (today's behaviour)", async () => {
    await memberA().ref("sync-rooms/A_seq1").set(room());
    await assertSucceeds(guest().ref("sync-rooms").get());
  });

  it("12. another member cannot delete, hijack or impersonate a room", async () => {
    await assertSucceeds(memberA().ref("sync-rooms/A_seq1").set(room()));
    const b = memberB();
    await assertFails(b.ref("sync-rooms/A_seq1").remove());
    await assertFails(
      b.ref("sync-rooms/A_seq1").update({ peerJsRoomCode: "EVIL" })
    );
    await assertFails(
      b.ref("sync-rooms/A_seq2").set(room({ sequenceId: "seq2" }))
    );
    await assertFails(b.ref("sync-rooms/B_seq1").set(room()));

    const stored = (await memberA().ref("sync-rooms/A_seq1").get()).val();
    expect(stored.peerJsRoomCode).toBe("tka-abc123");
  });

  it("13. the host's own bad rooms are refused", async () => {
    const db = memberA();
    const noCode = room();
    delete (noCode as Record<string, unknown>).peerJsRoomCode;

    await assertFails(db.ref("sync-rooms/A_seq1").set(noCode));
    await assertFails(
      db.ref("sync-rooms/A_seq1").set(room({ sequenceId: "other" }))
    );
    await assertFails(
      db
        .ref("sync-rooms/A_seq1")
        .set(room({ createdAt: Date.now() + 60 * 60 * 1000 }))
    );
    await assertFails(db.ref("sync-rooms/A_seq1").set(room({ extra: 1 })));
    await assertFails(
      db.ref("sync-rooms/A_seq1").set(room({ sequenceWord: "w".repeat(3000) }))
    );
  });

  it("14. signed out, read and write are refused", async () => {
    const db = signedOut();
    await assertFails(db.ref("sync-rooms").get());
    await assertFails(db.ref("sync-rooms/A_seq1").set(room()));
  });
});

describe("closed paths", () => {
  const closed = [
    "gallery-sessions",
    "sync-sessions",
    "invites",
    "friends",
    "users",
    "museums",
  ];

  it("15. members and admins can neither read nor write them", async () => {
    for (const db of [memberA(), adminClaim(), adminRole()]) {
      for (const path of closed) {
        await assertFails(db.ref(path).get());
        await assertFails(db.ref(`${path}/A/x`).get());
        await assertFails(db.ref(`${path}/A/x`).set({ a: 1 }));
      }
    }
    // The open chat write the old script allowed is gone.
    await assertFails(
      memberA().ref("gallery-sessions/s1/chat/m1").set({ text: "hi" })
    );
  });
});
