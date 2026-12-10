import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, it } from "vitest";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from "@firebase/rules-unit-testing";
import {
  addDoc,
  collection,
  collectionGroup,
  deleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  increment,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from "firebase/firestore";
import {
  deleteObject,
  getBytes,
  listAll,
  ref,
  uploadBytes,
} from "firebase/storage";
import {
  newPublicProfile,
  photoChanges,
} from "../../../src/lib/shared/auth/domain/public-profile-payload";

let testEnv: RulesTestEnvironment;

const ANON_UID = "anon-user-1";
const FULL_UID = "full-user-1";
const ADMIN_UID = "admin-user-1";

beforeAll(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: "the-kinetic-alphabet",
    firestore: {
      rules: readFileSync(
        resolve(__dirname, "../../../firestore.rules"),
        "utf8"
      ),
      host: "127.0.0.1",
      port: 8080,
    },
    storage: {
      rules: readFileSync(resolve(__dirname, "../../../storage.rules"), "utf8"),
      host: "127.0.0.1",
      port: 9199,
    },
  });
});

afterAll(async () => {
  await testEnv.cleanup();
});

beforeEach(async () => {
  await testEnv.clearFirestore();
  await testEnv.clearStorage();
});

// Long polling is load-bearing, not a preference: over gRPC/WebChannel the
// emulator write stream corrupts on this setup ("RESOURCE_EXHAUSTED: Received
// message larger than max" + max backoff, observed 2026-07-26), which wedges
// the shared emulator process and makes writes in LATER test files silently
// fail to land. See public-sequence-parity.rules.test.ts for the same fix.
const SDK_SETTINGS = { experimentalForceLongPolling: true };

// A guest = anonymous provider; a full user = a real provider (e.g. password).
function anonCtx() {
  return testEnv.authenticatedContext(ANON_UID, {
    firebase: { sign_in_provider: "anonymous" },
  });
}
function fullCtx() {
  return testEnv.authenticatedContext(FULL_UID, {
    firebase: { sign_in_provider: "password" },
  });
}
function adminCtx() {
  return testEnv.authenticatedContext(ADMIN_UID, {
    firebase: { sign_in_provider: "password" },
    role: "admin",
    admin: true,
    isAdmin: true,
  });
}

describe("profile photo storage", () => {
  it("accepts normalized WebP and generated PNG avatars from the owner", async () => {
    const storage = fullCtx().storage();

    await assertSucceeds(
      uploadBytes(
        ref(storage, `avatars/${FULL_UID}/device-photo.webp`),
        new Uint8Array([1, 2, 3]),
        { contentType: "image/webp" }
      )
    );
    await assertSucceeds(
      uploadBytes(
        ref(storage, `avatars/${FULL_UID}/generated.png`),
        new Uint8Array([1, 2, 3]),
        { contentType: "image/png" }
      )
    );
  });

  it("rejects raw JPEGs, oversized output, and cross-user writes", async () => {
    const ownerStorage = fullCtx().storage();
    const outsiderStorage = testEnv
      .authenticatedContext("other-user", {
        firebase: { sign_in_provider: "password" },
      })
      .storage();

    await assertFails(
      uploadBytes(
        ref(ownerStorage, `avatars/${FULL_UID}/raw.jpeg`),
        new Uint8Array([1]),
        { contentType: "image/jpeg" }
      )
    );
    await assertFails(
      uploadBytes(
        ref(ownerStorage, `avatars/${FULL_UID}/too-large.webp`),
        new Uint8Array(1024 * 1024),
        { contentType: "image/webp" }
      )
    );
    await assertFails(
      uploadBytes(
        ref(outsiderStorage, `avatars/${FULL_UID}/outsider.webp`),
        new Uint8Array([1]),
        { contentType: "image/webp" }
      )
    );
  });

  it("keeps avatars public and lets only the owner remove old versions", async () => {
    const path = `avatars/${FULL_UID}/replace-me.webp`;
    const ownerStorage = fullCtx().storage();
    const outsiderStorage = testEnv
      .authenticatedContext("other-user", {
        firebase: { sign_in_provider: "password" },
      })
      .storage();

    await assertSucceeds(
      uploadBytes(ref(ownerStorage, path), new Uint8Array([1]), {
        contentType: "image/webp",
      })
    );
    await assertSucceeds(getBytes(ref(outsiderStorage, path)));
    await assertFails(deleteObject(ref(outsiderStorage, path)));
    await assertSucceeds(deleteObject(ref(ownerStorage, path)));
  });
});

describe("saved Art admin preview", () => {
  it("allows admin reads while keeping cross-user creates and updates blocked", async () => {
    const collectionNames = [
      "mandala-collection",
      "tunnel-collection",
      "scene-3d-collection",
    ];

    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      for (const collectionName of collectionNames) {
        await setDoc(doc(db, `users/${FULL_UID}/${collectionName}/saved-art`), {
          name: "Saved Art",
        });
      }
    });

    const admin = adminCtx().firestore(SDK_SETTINGS);
    const nonOwner = testEnv
      .authenticatedContext("other-user", {
        firebase: { sign_in_provider: "password" },
      })
      .firestore(SDK_SETTINGS);

    for (const collectionName of collectionNames) {
      const path = `users/${FULL_UID}/${collectionName}/saved-art`;
      await assertSucceeds(getDoc(doc(admin, path)));
      await assertFails(getDoc(doc(nonOwner, path)));
      await assertFails(updateDoc(doc(admin, path), { name: "Changed" }));
      await assertFails(
        setDoc(doc(admin, `users/${FULL_UID}/${collectionName}/new-art`), {
          name: "New Art",
        })
      );
    }
  });

  it("keeps tunnel revisions owner-private and immutable", async () => {
    const digest = "a".repeat(64);
    const revisionId = `v1_${digest}`;
    const path = `users/${FULL_UID}/tunnel-collection/tunnel-1/revisions/${revisionId}`;
    const revision = {
      artifactType: "tunnel",
      artifactId: "tunnel-1",
      revisionId,
      contentDigest: digest,
      digestAlgorithm: "SHA-256",
      digestVersion: 1,
      payload: { poster: "data:image/webp;base64,AA" },
      createdAt: 1,
    };
    const owner = fullCtx().firestore(SDK_SETTINGS);
    const outsider = testEnv
      .authenticatedContext("other-user", {
        firebase: { sign_in_provider: "password" },
      })
      .firestore(SDK_SETTINGS);

    await assertSucceeds(setDoc(doc(owner, path), revision));
    await assertSucceeds(setDoc(doc(owner, path), revision));
    await assertSucceeds(getDoc(doc(owner, path)));
    await assertFails(getDoc(doc(outsider, path)));
    await assertFails(
      updateDoc(doc(owner, path), { payload: { poster: "changed" } })
    );
    await assertFails(deleteDoc(doc(owner, path)));
  });
});

describe("sequence subject revisions", () => {
  it("retains a public subject immutably and rejects unrelated writers", async () => {
    const digest = "b".repeat(64);
    const revisionId = `v1_${digest}`;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(SDK_SETTINGS), "publicSequences/seq-1"),
        {
          ownerId: FULL_UID,
          contentHash: "c".repeat(64),
          contentHashVersion: 2,
        }
      );
    });
    const revision = {
      subjectType: "sequence",
      sequenceId: "seq-1",
      artifactId: "seq-1",
      ownerId: FULL_UID,
      revisionId,
      contentDigest: digest,
      digestAlgorithm: "SHA-256",
      digestVersion: 1,
      contentHash: "c".repeat(64),
      contentHashVersion: 2,
      publicationState: "public",
      projectionSchemaVersion: 2,
      payload: { word: "ABCD" },
      createdAt: new Date(),
    };
    const owner = fullCtx().firestore(SDK_SETTINGS);
    const outsider = testEnv
      .authenticatedContext("other-user", {
        firebase: { sign_in_provider: "password" },
      })
      .firestore(SDK_SETTINGS);
    const ref = doc(owner, `sequenceRevisions/${revisionId}`);

    await assertSucceeds(setDoc(ref, revision));
    await assertSucceeds(getDoc(ref));
    await assertSucceeds(
      getDoc(
        doc(
          testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
          `sequenceRevisions/${revisionId}`
        )
      )
    );
    await assertFails(
      setDoc(doc(outsider, `sequenceRevisions/v1_${"d".repeat(64)}`), {
        ...revision,
        revisionId: `v1_${"d".repeat(64)}`,
        contentDigest: "d".repeat(64),
        ownerId: "other-user",
      })
    );
    await assertFails(updateDoc(ref, { payload: { word: "WXYZ" } }));
    await assertFails(deleteDoc(ref));
  });
});

describe("guest profiles stay out of the directory", () => {
  it("lets a guest write an unlisted (version 0) profile, and only a guest", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `users/${ANON_UID}`), {
        publicProfileVersion: 0,
        displayName: "Anonymous User",
        isAnonymous: true,
      })
    );
    // Readable by id, like any public profile.
    await assertSucceeds(
      getDoc(
        doc(
          testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
          `users/${ANON_UID}`
        )
      )
    );

    const fullDb = fullCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(fullDb, `users/${FULL_UID}`), {
        publicProfileVersion: 0,
        displayName: "Not a guest",
        isAnonymous: false,
      })
    );
  });

  it("refuses a guest session that writes itself listed or not a guest", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    const ref = doc(db, `users/${ANON_UID}`);
    // The 2026-11-07 audit's exact forgery.
    await assertFails(
      setDoc(ref, {
        publicProfileVersion: 2,
        isAnonymous: false,
        displayName: "Austen Cloud",
        photoURL: "https://example.com/a.webp",
      })
    );
    await assertFails(
      setDoc(ref, { publicProfileVersion: 2, displayName: "Listed guest" })
    );
    await assertFails(
      setDoc(ref, {
        publicProfileVersion: 0,
        isAnonymous: false,
        displayName: "Not a guest",
      })
    );

    // Nor can a guest upgrade its own existing doc.
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), `users/${ANON_UID}`), {
        publicProfileVersion: 0,
        displayName: "Anonymous User",
        isAnonymous: true,
      });
    });
    await assertFails(updateDoc(ref, { publicProfileVersion: 2 }));
    await assertFails(
      updateDoc(ref, { isAnonymous: false, publicProfileVersion: 2 })
    );
    await assertSucceeds(updateDoc(ref, { displayName: "Still a guest" }));
  });

  it("upgrading lists the profile in one write; the directory query never sees a guest", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
        publicProfileVersion: 0,
        displayName: "Was a guest",
        isAnonymous: true,
      });
    });
    const ref = doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`);
    // Clearing the guest flag alone would leave a non-guest at version 0.
    await assertFails(updateDoc(ref, { isAnonymous: false }));
    await assertSucceeds(
      updateDoc(ref, { isAnonymous: false, publicProfileVersion: 2 })
    );

    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), "users/guest-2"), {
        publicProfileVersion: 0,
        displayName: "Anonymous User",
        isAnonymous: true,
      });
    });
    await assertFails(
      getDocs(
        query(
          collection(
            testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
            "users"
          ),
          where("publicProfileVersion", "==", 0)
        )
      )
    );
  });
});

describe("the sign-in sync's own profile writes", () => {
  // These write the object user-document-manager.ts writes (newPublicProfile,
  // photoChanges), so a rules change that refuses the app's own sign-up fails
  // here and not in production.
  async function createFull(photoURL: string | null, handle: string) {
    const db = fullCtx().firestore(SDK_SETTINGS);
    const profile = newPublicProfile(
      { isAnonymous: false, photoURL },
      "Full User",
      serverTimestamp
    );
    // Same writes as claimHandleFromName's transaction.
    const batch = writeBatch(db);
    batch.set(doc(db, `usernames/${handle}`), {
      userId: FULL_UID,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(
      doc(db, `users/${FULL_UID}`),
      { ...profile, username: handle, usernameLowercase: handle },
      { merge: true }
    );
    return batch.commit();
  }

  it("creates a Google user's profile with their photo", async () => {
    await assertSucceeds(
      createFull("https://lh3.googleusercontent.com/a/photo=s96-c", "full.user")
    );
  });

  it("creates an email user's profile with no photo", async () => {
    await assertSucceeds(createFull(null, "full.user"));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const stored = await getDoc(
        doc(context.firestore(SDK_SETTINGS), `users/${FULL_UID}`)
      );
      if (stored.data()?.photoURL !== null) throw new Error("photo not null");
    });
  });

  it("creates a guest's unlisted profile with no handle", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(
        doc(db, `users/${ANON_UID}`),
        newPublicProfile(
          { isAnonymous: true, photoURL: null },
          "Anonymous User",
          serverTimestamp
        )
      )
    );
  });

  it("takes the first sign-in update of an existing user with no photo", async () => {
    const seed = (extra: Record<string, unknown>) =>
      testEnv.withSecurityRulesDisabled(async (context) => {
        await setDoc(doc(context.firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
          publicProfileVersion: 2,
          displayName: "Full User",
          isAnonymous: false,
          ...extra,
        });
      });
    const update = (existing: Record<string, unknown>) =>
      setDoc(
        doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`),
        {
          ...photoChanges(null, existing),
          updatedAt: serverTimestamp(),
          lastActivityDate: serverTimestamp(),
        },
        { merge: true }
      );

    // No picture stored at all.
    await seed({});
    await assertSucceeds(update({}));

    // A generated data: picture stored by an older build is cleared to null.
    const legacy = {
      photoURL: "data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E",
      avatar: "data:image/svg+xml,%3Csvg%3E%3C%2Fsvg%3E",
    };
    await seed(legacy);
    await assertSucceeds(update(legacy));
  });
});

describe("sign-ups from app bundles cached before 2026-11-07", () => {
  // The transition window in firestore.rules (isLegacyClientCreate) closes on
  // 2026-12-15. The emulator cannot move time, so these assert today's side;
  // delete this block with the window.
  const generated = `data:image/svg+xml,${encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#3a7bd5" /></svg>'
  )}`;
  const oldPayload = {
    publicProfileVersion: 2,
    displayName: "Mary Jane",
    username: "mary-jane_123",
    usernameLowercase: "mary-jane_123",
    photoURL: generated,
    avatar: generated,
    sequenceCount: 0,
    isAdmin: false,
    isAnonymous: false,
  };

  it("takes the old two-step sign-up: profile first, reservation second", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(setDoc(doc(db, `users/${FULL_UID}`), oldPayload));
    await assertSucceeds(
      setDoc(doc(db, "usernames/mary-jane_123"), { userId: FULL_UID })
    );
  });

  it("still refuses an unreserved handle or a generated picture on update", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
        publicProfileVersion: 2,
        displayName: "Full User",
        isAnonymous: false,
      });
    });
    const ref = doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`);
    await assertFails(
      updateDoc(ref, { username: "mary.jane", usernameLowercase: "mary.jane" })
    );
    await assertFails(updateDoc(ref, { photoURL: generated }));
  });

  it("still refuses a handle that does not match its lowercase copy", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `users/${FULL_UID}`), {
        ...oldPayload,
        username: "Mary-Jane",
        usernameLowercase: "mary-jane",
      })
    );
  });
});

describe("profile values, handles and map records a script could forge", () => {
  async function seed(profile: Record<string, unknown> = {}) {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, `users/${FULL_UID}`), {
        publicProfileVersion: 2,
        displayName: "Full User",
        username: "Old-Name",
        usernameLowercase: "old-name",
        ...profile,
      });
      await setDoc(doc(db, "usernames/old-name"), { userId: FULL_UID });
      await setDoc(doc(db, "usernames/taken.name"), { userId: "someone-else" });
    });
  }
  const me = () => fullCtx().firestore(SDK_SETTINGS);
  const myProfile = () => doc(me(), `users/${FULL_UID}`);

  it("bounds the name, bio, pronouns, colour and pictures", async () => {
    await seed();
    await assertSucceeds(updateDoc(myProfile(), { displayName: "x".repeat(50) }));
    await assertFails(updateDoc(myProfile(), { displayName: "x".repeat(51) }));
    await assertFails(updateDoc(myProfile(), { displayName: "" }));
    await assertFails(updateDoc(myProfile(), { displayName: "Ann\nYour account is locked" }));
    await assertSucceeds(updateDoc(myProfile(), { bio: "line one\nline two" }));
    await assertFails(updateDoc(myProfile(), { bio: "b".repeat(501) }));
    await assertFails(updateDoc(myProfile(), { pronouns: "p".repeat(51) }));
    await assertSucceeds(updateDoc(myProfile(), { profileColor: "#a1b2c3" }));
    await assertFails(updateDoc(myProfile(), { profileColor: "red; background:url(x)" }));
    await assertSucceeds(updateDoc(myProfile(), { photoURL: "https://example.com/a.webp" }));
    await assertFails(updateDoc(myProfile(), { photoURL: "javascript:alert(1)" }));
    await assertFails(updateDoc(myProfile(), { avatar: "http://example.com/a.png" }));
    await assertFails(
      updateDoc(myProfile(), { avatar: `https://example.com/${"a".repeat(2048)}` })
    );
  });

  it("keeps an older handle working while it is unchanged", async () => {
    await seed();
    await assertSucceeds(updateDoc(myProfile(), { bio: "Still me" }));
  });

  it("takes a new handle only with this person's reservation, written with it", async () => {
    await seed();
    await assertFails(
      updateDoc(myProfile(), { username: "new.name", usernameLowercase: "new.name" })
    );
    await assertFails(
      updateDoc(myProfile(), { username: "taken.name", usernameLowercase: "taken.name" })
    );
    await assertFails(
      updateDoc(myProfile(), { username: "New.Name", usernameLowercase: "new.name" })
    );
    // A reservation on its own is refused: it would let a script hoard names.
    await assertFails(setDoc(doc(me(), "usernames/hoarded"), { userId: FULL_UID }));

    // A rename: the new reservation, the profile and the old release together.
    const db = me();
    const batch = writeBatch(db);
    batch.set(doc(db, "usernames/new.name"), { userId: FULL_UID });
    batch.update(doc(db, `users/${FULL_UID}`), {
      username: "new.name",
      usernameLowercase: "new.name",
    });
    batch.delete(doc(db, "usernames/old-name"));
    await assertSucceeds(batch.commit());
  });

  it("refuses reserved handles and handles outside the client's shape", async () => {
    await seed();
    const rename = (handle: string) => {
      const db = me();
      const batch = writeBatch(db);
      batch.set(doc(db, `usernames/${handle}`), { userId: FULL_UID });
      batch.update(doc(db, `users/${FULL_UID}`), {
        username: handle,
        usernameLowercase: handle,
      });
      return batch.commit();
    };
    for (const bad of ["admin", "tkaflowarts", "a..b", "a___b", "_abc", "abc.", ".abc"]) {
      await assertFails(rename(bad));
    }
    await assertSucceeds(rename("a__b.c"));
    // A reserved name's reservation is refused even if the profile holds it.
    await seed({ username: "support", usernameLowercase: "support" });
    await assertFails(setDoc(doc(me(), "usernames/support"), { userId: FULL_UID }));
  });

  it("lets an owner put back the missing reservation for the handle they hold", async () => {
    await seed({ username: "kept", usernameLowercase: "kept" });
    await assertSucceeds(setDoc(doc(me(), "usernames/kept"), { userId: FULL_UID }));
  });

  it("never lets an owner write moderation or privilege fields", async () => {
    await seed();
    await assertFails(updateDoc(myProfile(), { isDisabled: false }));
    await assertFails(updateDoc(myProfile(), { isFeatured: true }));
    await assertFails(updateDoc(myProfile(), { role: "moderator" }));
    await assertFails(updateDoc(myProfile(), { isAdmin: true }));
  });

  it("takes a map record only in the shape the map writes", async () => {
    const ref = doc(me(), `userLocations/${FULL_UID}`);
    const record = {
      userId: FULL_UID,
      city: "Chicago",
      country: "United States",
      countryCode: "US",
      cityCenterCoordinates: { lat: 41.88, lng: -87.63 },
      visibility: "public",
    };
    await assertSucceeds(setDoc(ref, record));
    await assertFails(setDoc(ref, { ...record, city: "c".repeat(61) }));
    await assertFails(
      setDoc(ref, { ...record, cityCenterCoordinates: { lat: 91, lng: 0 } })
    );
    await assertFails(
      setDoc(ref, { ...record, cityCenterCoordinates: { lat: "41", lng: 0 } })
    );
    await assertFails(setDoc(ref, { ...record, exactAddress: "1 Main St" }));
    await assertFails(setDoc(ref, { ...record, userId: "someone-else" }));
  });
});

describe("user profile privilege boundaries", () => {
  async function seedProfiles() {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, `users/${FULL_UID}`), {
        publicProfileVersion: 2,
        displayName: "Full User",
        bio: "Original",
        role: "user",
        isAdmin: false,
      });
      await setDoc(doc(db, `users/${ADMIN_UID}`), {
        publicProfileVersion: 2,
        displayName: "Admin",
        role: "admin",
        isAdmin: true,
      });
    });
  }

  it("allows owner public-profile edits but rejects role escalation", async () => {
    await seedProfiles();
    const ref = doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`);

    await assertSucceeds(updateDoc(ref, { bio: "Updated" }));
    await assertFails(updateDoc(ref, { role: "admin", isAdmin: true }));
    await assertFails(updateDoc(ref, { adminNotes: "read private note" }));
    await assertFails(updateDoc(ref, { followerCount: 999999 }));
  });

  it("rejects privileged fields during owner profile creation", async () => {
    const uid = "new-full-user";
    const db = testEnv
      .authenticatedContext(uid, { firebase: { sign_in_provider: "password" } })
      .firestore(SDK_SETTINGS);

    await assertSucceeds(
      setDoc(doc(db, `users/${uid}`), {
        publicProfileVersion: 2,
        displayName: "Safe profile",
      })
    );
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await deleteDoc(doc(context.firestore(SDK_SETTINGS), `users/${uid}`));
    });
    await assertFails(
      setDoc(doc(db, `users/${uid}`), {
        publicProfileVersion: 2,
        displayName: "Self Promoted",
        role: "admin",
        isAdmin: true,
      })
    );
    await assertFails(
      setDoc(doc(db, `users/${uid}`), {
        publicProfileVersion: 2,
        displayName: "Inflated creator",
        sequenceCount: 999999,
        collectionCount: 999999,
      })
    );
  });

  it("lets owners observe a missing profile before safe client provisioning", async () => {
    const fullDb = testEnv
      .authenticatedContext("missing-full-profile", {
        firebase: { sign_in_provider: "password" },
      })
      .firestore(SDK_SETTINGS);
    const anonDb = testEnv
      .authenticatedContext("missing-anon-profile", {
        firebase: { sign_in_provider: "anonymous" },
      })
      .firestore(SDK_SETTINGS);

    await assertSucceeds(getDoc(doc(fullDb, "users/missing-full-profile")));
    await assertSucceeds(getDoc(doc(anonDb, "users/missing-anon-profile")));
  });

  it("keeps privileged profile mutations available to administrators", async () => {
    await seedProfiles();
    const ref = doc(adminCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`);
    await assertSucceeds(updateDoc(ref, { role: "tester", isAdmin: false }));
  });

  it("does not trust an admin-looking public profile without signed claims", async () => {
    await seedProfiles();
    const ref = doc(fullCtx().firestore(SDK_SETTINGS), `users/${ADMIN_UID}`);
    await assertFails(updateDoc(ref, { role: "tester", isAdmin: false }));
  });

  it("blocks legacy private fields from public reads until server migration", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
        displayName: "Legacy User",
        adminLabel: "Tuesday jam",
        adminNotes: "Private note",
      });
    });
    await assertFails(
      getDoc(
        doc(
          testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
          `users/${FULL_UID}`
        )
      )
    );
    await assertFails(
      getDoc(doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`))
    );
    await assertSucceeds(
      getDoc(doc(adminCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`))
    );
    await assertFails(
      getDocs(
        collection(
          testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
          "users"
        )
      )
    );
    await assertFails(
      updateDoc(doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
        publicProfileVersion: 2,
      })
    );
  });

  it("keeps migrated public profiles queryable", async () => {
    await seedProfiles();
    await assertSucceeds(
      getDocs(
        query(
          collection(
            testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
            "users"
          ),
          where("publicProfileVersion", "==", 2)
        )
      )
    );
  });

  it("denies public user lists that do not constrain the migration marker", async () => {
    await seedProfiles();
    await assertFails(
      getDocs(
        collection(
          testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
          "users"
        )
      )
    );
  });

  it("denies marked profiles containing email, location, or unknown fields", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, "users/private-email"), {
        publicProfileVersion: 2,
        displayName: "Email",
        email: "private@example.test",
      });
      await setDoc(doc(db, "users/private-location"), {
        publicProfileVersion: 2,
        displayName: "Location",
        lastLocation: { lat: 1, lng: 2 },
      });
      await setDoc(doc(db, "users/private-unknown"), {
        publicProfileVersion: 2,
        displayName: "Unknown",
        secretAnswer: "private",
      });
    });
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(db, "users/private-email")));
    await assertFails(getDoc(doc(db, "users/private-location")));
    await assertFails(getDoc(doc(db, "users/private-unknown")));
    const ownerDb = testEnv
      .authenticatedContext("private-create", {
        firebase: { sign_in_provider: "password" },
      })
      .firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(ownerDb, "users/private-create"), {
        publicProfileVersion: 2,
        displayName: "Unsafe",
        secretAnswer: "private",
      })
    );
  });

  it("keeps private admin metadata inaccessible to every client", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(SDK_SETTINGS), `userAdminMetadata/${FULL_UID}`),
        { adminNotes: "Private note" }
      );
    });
    await assertFails(
      getDoc(
        doc(
          testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
          `userAdminMetadata/${FULL_UID}`
        )
      )
    );
    await assertFails(
      getDoc(
        doc(adminCtx().firestore(SDK_SETTINGS), `userAdminMetadata/${FULL_UID}`)
      )
    );
  });
});

describe("protected user document boundaries", () => {
  async function seedProtectedDocuments() {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, `userPrivateProfiles/${FULL_UID}`), {
        email: "owner@example.test",
        lastLocation: { city: "Chicago" },
      });
      await setDoc(
        doc(db, `users/${FULL_UID}/settings/notificationPreferences`),
        { notificationPreferences: { push: true } }
      );
      await setDoc(doc(db, `users/${FULL_UID}/settings/featureOverrides`), {
        enabledFeatures: ["beta"],
        disabledFeatures: [],
      });
      await setDoc(doc(db, `users/${FULL_UID}/moderation/status`), {
        hasActiveWarning: true,
        lastWarningReportId: "report-1",
      });
    });
  }

  it("limits private profiles to the owner and admin reads", async () => {
    await seedProtectedDocuments();
    const path = `userPrivateProfiles/${FULL_UID}`;
    const owner = fullCtx().firestore(SDK_SETTINGS);
    const other = anonCtx().firestore(SDK_SETTINGS);
    const admin = adminCtx().firestore(SDK_SETTINGS);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);

    await assertSucceeds(getDoc(doc(owner, path)));
    await assertSucceeds(updateDoc(doc(owner, path), { email: "new@test.io" }));
    await assertSucceeds(
      updateDoc(doc(owner, path), {
        postHogSessionId: "session-123",
        postHogSessionCapturedAt: new Date(),
      })
    );
    await assertFails(updateDoc(doc(owner, path), { adminNotes: "no" }));
    await assertFails(getDoc(doc(other, path)));
    await assertFails(updateDoc(doc(other, path), { email: "no@test.io" }));
    await assertFails(getDoc(doc(signedOut, path)));
    await assertSucceeds(getDoc(doc(admin, path)));
    await assertFails(updateDoc(doc(admin, path), { email: "admin@test.io" }));
  });

  it("keeps settings private and scopes admin writes to feature overrides", async () => {
    await seedProtectedDocuments();
    const notifications = `users/${FULL_UID}/settings/notificationPreferences`;
    const overrides = `users/${FULL_UID}/settings/featureOverrides`;
    const owner = fullCtx().firestore(SDK_SETTINGS);
    const other = anonCtx().firestore(SDK_SETTINGS);
    const admin = adminCtx().firestore(SDK_SETTINGS);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);

    await assertSucceeds(getDoc(doc(owner, notifications)));
    await assertSucceeds(
      updateDoc(doc(owner, notifications), {
        notificationPreferences: { push: false },
      })
    );
    await assertFails(getDoc(doc(other, notifications)));
    await assertFails(getDoc(doc(signedOut, notifications)));
    await assertSucceeds(getDoc(doc(admin, notifications)));
    await assertFails(
      updateDoc(doc(admin, notifications), {
        notificationPreferences: { push: false },
      })
    );
    await assertSucceeds(
      updateDoc(doc(admin, overrides), {
        enabledFeatures: [],
        disabledFeatures: ["beta"],
      })
    );
    await assertFails(
      updateDoc(doc(owner, overrides), {
        enabledFeatures: ["beta", "premium"],
      })
    );
  });

  it("lets owners acknowledge warnings without controlling moderation state", async () => {
    await seedProtectedDocuments();
    const path = `users/${FULL_UID}/moderation/status`;
    const owner = fullCtx().firestore(SDK_SETTINGS);
    const other = anonCtx().firestore(SDK_SETTINGS);
    const admin = adminCtx().firestore(SDK_SETTINGS);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);

    await assertSucceeds(getDoc(doc(owner, path)));
    await assertSucceeds(
      updateDoc(doc(owner, path), { hasActiveWarning: false })
    );
    await assertFails(updateDoc(doc(owner, path), { hasActiveWarning: true }));
    await assertFails(
      setDoc(doc(owner, `users/${FULL_UID}/moderation/new-status`), {
        hasActiveWarning: false,
      })
    );
    await assertFails(getDoc(doc(other, path)));
    await assertFails(getDoc(doc(signedOut, path)));
    await assertSucceeds(getDoc(doc(admin, path)));
    await assertSucceeds(
      updateDoc(doc(admin, path), {
        hasActiveWarning: true,
        lastWarningReportId: "report-2",
      })
    );
    await assertSucceeds(deleteDoc(doc(admin, path)));
  });
});

describe("anonymous guests: own data", () => {
  it("can write their own sequence", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `users/${ANON_UID}/sequences/s1`), {
        userId: ANON_UID,
        steps: [],
      })
    );
  });
  it("can write their own learning progress", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `users/${ANON_UID}/learningProgress/p1`), {
        userId: ANON_UID,
        value: 1,
      })
    );
  });
});

describe("anonymous guests: community write paths are denied", () => {
  it("cannot create feedback", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `feedback/f1`), { userId: ANON_UID, text: "x" })
    );
  });
  it("cannot publish to publicSequences", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `publicSequences/seq1`), { ownerId: ANON_UID, steps: [] })
    );
  });
  it("cannot claim a username", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `usernames/cooldude`), { userId: ANON_UID })
    );
  });
  it("cannot create a userLocation (community map)", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `userLocations/${ANON_UID}`), {
        userId: ANON_UID,
        lat: 0,
        lng: 0,
      })
    );
  });
  it("cannot create a shortcode", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(setDoc(doc(db, `shortcodes/abc123`), { encoded: "abc" }));
  });
  it("cannot create a userReport", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `userReports/r1`), {
        reporterId: ANON_UID,
        reportedUserId: "someone-else",
      })
    );
  });
  it("cannot create a video", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(setDoc(doc(db, `videos/v1`), { creatorId: ANON_UID }));
  });
  it("cannot publish a publicHandPath", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `publicHandPaths/hp1`), { ownerId: ANON_UID })
    );
  });
  it("cannot publish a publicSoloProp", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `publicSoloProps/sp1`), { ownerId: ANON_UID })
    );
  });
  it("cannot create a festivalSubmission", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(setDoc(doc(db, `festivalSubmissions/fs1`), {}));
  });
  it("cannot cast a hallOfShame vote", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `hallOfShameVotes/${ANON_UID}_seqX`), {
        voterId: ANON_UID,
        sequenceId: "seqX",
      })
    );
  });
  it("cannot create a hallOfShame report", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `hallOfShameReports/r1`), { reporterId: ANON_UID })
    );
  });
});

describe("Hall of Shame age verification", () => {
  async function seedApprovedEntry() {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(SDK_SETTINGS), "hallOfShame/approved-entry"),
        {
          ownerId: "another-user",
          status: "approved",
          hidden: false,
        }
      );
    });
  }

  it("accepts age verification from the owner-private profile", async () => {
    await seedApprovedEntry();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(SDK_SETTINGS), `userPrivateProfiles/${FULL_UID}`),
        { ageVerifiedAt: new Date() }
      );
    });

    await assertSucceeds(
      getDoc(
        doc(fullCtx().firestore(SDK_SETTINGS), "hallOfShame/approved-entry")
      )
    );
  });

  it("does not trust a legacy public age-verification field", async () => {
    await seedApprovedEntry();
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
        publicProfileVersion: 2,
        displayName: "Legacy Verified User",
        ageVerifiedAt: new Date(),
      });
    });

    await assertFails(
      getDoc(
        doc(fullCtx().firestore(SDK_SETTINGS), "hallOfShame/approved-entry")
      )
    );
  });
});

describe("video visibility boundaries", () => {
  const OWNER_UID = "video-owner";
  const COLLABORATOR_UID = "video-collaborator";
  const STRANGER_UID = "video-stranger";

  function userCtx(uid: string) {
    return testEnv
      .authenticatedContext(uid, {
        firebase: { sign_in_provider: "password" },
      })
      .firestore(SDK_SETTINGS);
  }

  async function seedVideos() {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      const shared = {
        sequenceId: "sequence-1",
        collaboratorIds: [],
        pendingInviteUserIds: [],
      };

      await setDoc(doc(db, "videos/public-video"), {
        ...shared,
        creatorId: OWNER_UID,
        visibility: "public",
      });
      await setDoc(doc(db, "videos/private-video"), {
        ...shared,
        creatorId: OWNER_UID,
        visibility: "private",
      });
      await setDoc(doc(db, "videos/collaborator-video"), {
        ...shared,
        creatorId: OWNER_UID,
        visibility: "collaborators-only",
        collaboratorIds: [OWNER_UID, COLLABORATOR_UID],
      });
      await setDoc(doc(db, "videos/pending-video"), {
        ...shared,
        creatorId: OWNER_UID,
        visibility: "collaborators-only",
        pendingInviteUserIds: [COLLABORATOR_UID],
      });
    });
  }

  it("allows only the audiences selected by the creator", async () => {
    await seedVideos();

    const owner = userCtx(OWNER_UID);
    const collaborator = userCtx(COLLABORATOR_UID);
    const stranger = userCtx(STRANGER_UID);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);

    await assertSucceeds(getDoc(doc(stranger, "videos/public-video")));
    await assertFails(getDoc(doc(signedOut, "videos/public-video")));
    await assertSucceeds(getDoc(doc(owner, "videos/private-video")));
    await assertFails(getDoc(doc(collaborator, "videos/private-video")));
    await assertSucceeds(
      getDoc(doc(collaborator, "videos/collaborator-video"))
    );
    await assertFails(getDoc(doc(stranger, "videos/collaborator-video")));
    await assertSucceeds(getDoc(doc(collaborator, "videos/pending-video")));
  });

  it("requires collection queries to prove one allowed audience", async () => {
    await seedVideos();
    const collaborator = userCtx(COLLABORATOR_UID);
    const owner = userCtx(OWNER_UID);

    await assertSucceeds(
      getDocs(
        query(
          collection(collaborator, "videos"),
          where("visibility", "==", "public")
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(collaborator, "videos"),
          where("visibility", "==", "collaborators-only"),
          where("collaboratorIds", "array-contains", COLLABORATOR_UID)
        )
      )
    );
    await assertSucceeds(
      getDocs(
        query(collection(owner, "videos"), where("creatorId", "==", OWNER_UID))
      )
    );
    await assertSucceeds(
      getDocs(
        query(
          collection(collaborator, "videos"),
          where("pendingInviteUserIds", "array-contains", COLLABORATOR_UID)
        )
      )
    );
    await assertFails(
      getDocs(
        query(
          collection(collaborator, "videos"),
          where("sequenceId", "==", "sequence-1")
        )
      )
    );
  });

  it("keeps publishing and creator identity out of collaborator updates", async () => {
    await seedVideos();
    const collaboratorRef = doc(
      userCtx(COLLABORATOR_UID),
      "videos/collaborator-video"
    );
    const ownerRef = doc(userCtx(OWNER_UID), "videos/collaborator-video");

    await assertSucceeds(
      updateDoc(collaboratorRef, {
        beatMap: { beatTimestamps: [0, 1], stepCount: 1, source: "manual" },
        updatedAt: new Date(),
      })
    );
    await assertFails(updateDoc(collaboratorRef, { visibility: "public" }));
    await assertFails(updateDoc(ownerRef, { creatorId: STRANGER_UID }));
  });
});

describe("full users: community write paths succeed", () => {
  it("can create feedback", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `feedback/f1`), { userId: FULL_UID, text: "x" })
    );
  });
  it("can no longer publish a legacy-shape doc to publicSequences (phase 4)", async () => {
    // The full publish-transaction shape (schema 2 + owner parity + claim,
    // all getAfter-proven) lives in public-sequence-parity.rules.test.ts.
    // Here: the phase-2 legacy allowance is gone — a bare write is denied
    // even for a full user.
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `publicSequences/seq1`), { ownerId: FULL_UID, steps: [] })
    );
  });
  it("can claim a username, together with the profile that shows it", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    const batch = writeBatch(db);
    batch.set(doc(db, `usernames/cooldude`), { userId: FULL_UID });
    batch.set(doc(db, `users/${FULL_UID}`), {
      publicProfileVersion: 2,
      displayName: "Cool Dude",
      username: "cooldude",
      usernameLowercase: "cooldude",
    });
    await assertSucceeds(batch.commit());
  });
  it("can create a shortcode with the strict mint shape (phase 4)", async () => {
    // Payload-derived label fields are required at mint; a hash-less mint
    // carries no claim. The claim-linked mint shape is covered in
    // public-sequence-parity.rules.test.ts.
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `shortcodes/abc123`), {
        encoded: "abc",
        payloadWord: "AB",
        payloadStepCount: 2,
        payloadSchemaVersion: 2,
      })
    );
    // The pre-phase-4 label-less mint is the drift class the label repair
    // cleaned — denied.
    await assertFails(setDoc(doc(db, `shortcodes/abc124`), { encoded: "abc" }));
  });
  it("can create a userReport", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `userReports/r1`), {
        reporterId: FULL_UID,
        reportedUserId: "someone-else",
      })
    );
  });
  it("can create a video", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `videos/v1`), {
        creatorId: FULL_UID,
        visibility: "private",
      })
    );
    await assertFails(
      setDoc(doc(db, `videos/v2`), {
        creatorId: FULL_UID,
        visibility: "friends-only",
      })
    );
  });
  it("can publish a publicHandPath", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `publicHandPaths/hp1`), { ownerId: FULL_UID })
    );
  });
  it("can publish a publicSoloProp", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `publicSoloProps/sp1`), { ownerId: FULL_UID })
    );
  });
  it("can create a festivalSubmission", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(setDoc(doc(db, `festivalSubmissions/fs1`), {}));
  });
});

describe("public hand paths and solo props: only the stored owner may update", () => {
  const OTHER_UID = "hand-path-owner-1";

  for (const collectionName of ["publicHandPaths", "publicSoloProps"]) {
    describe(collectionName, () => {
      beforeEach(async () => {
        await testEnv.withSecurityRulesDisabled(async (context) => {
          const db = context.firestore(SDK_SETTINGS);
          await setDoc(doc(db, `${collectionName}/theirs`), {
            ownerId: OTHER_UID,
            length: 4,
          });
          await setDoc(doc(db, `${collectionName}/mine`), {
            ownerId: FULL_UID,
            length: 4,
          });
        });
      });

      it("refuses a full user writing their own uid over someone else's entry", async () => {
        const db = fullCtx().firestore(SDK_SETTINGS);
        await assertFails(
          setDoc(doc(db, `${collectionName}/theirs`), {
            ownerId: FULL_UID,
            length: 99,
          })
        );
        await assertFails(
          setDoc(
            doc(db, `${collectionName}/theirs`),
            { ownerId: FULL_UID, length: 99 },
            { merge: true }
          )
        );
        await assertFails(deleteDoc(doc(db, `${collectionName}/theirs`)));
      });

      it("lets the owner update their entry but not hand it to someone else", async () => {
        const db = fullCtx().firestore(SDK_SETTINGS);
        await assertSucceeds(
          setDoc(
            doc(db, `${collectionName}/mine`),
            { ownerId: FULL_UID, length: 5 },
            { merge: true }
          )
        );
        await assertFails(
          updateDoc(doc(db, `${collectionName}/mine`), { ownerId: OTHER_UID })
        );
      });

      it("still lets a full user create a new entry in their own name", async () => {
        const db = fullCtx().firestore(SDK_SETTINGS);
        await assertSucceeds(
          setDoc(doc(db, `${collectionName}/fresh`), { ownerId: FULL_UID })
        );
        await assertFails(
          setDoc(doc(db, `${collectionName}/fresh-2`), { ownerId: OTHER_UID })
        );
      });
    });
  }
});

describe("collections: private is server-private, public is world-readable", () => {
  const OWNER = "coll-owner-1";
  const OTHER = "coll-other-1";

  function userCtx(uid: string) {
    return testEnv.authenticatedContext(uid, {
      firebase: { sign_in_provider: "password" },
    });
  }

  async function seed() {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore(SDK_SETTINGS);
      await setDoc(doc(db, `users/${OWNER}/collections/pub`), {
        ownerId: OWNER,
        isPublic: true,
        name: "Public picks",
      });
      await setDoc(doc(db, `users/${OWNER}/collections/priv`), {
        ownerId: OWNER,
        isPublic: false,
        name: "Gift ideas",
      });
    });
  }

  it("anyone (unauthenticated) can read a PUBLIC collection", async () => {
    await seed();
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertSucceeds(getDoc(doc(db, `users/${OWNER}/collections/pub`)));
  });

  it("an unauthenticated user CANNOT read a PRIVATE collection", async () => {
    await seed();
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(db, `users/${OWNER}/collections/priv`)));
  });

  it("a signed-in stranger CANNOT read someone else's PRIVATE collection", async () => {
    await seed();
    const db = userCtx(OTHER).firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(db, `users/${OWNER}/collections/priv`)));
  });

  it("the owner CAN read their own PRIVATE collection", async () => {
    await seed();
    const db = userCtx(OWNER).firestore(SDK_SETTINGS);
    await assertSucceeds(getDoc(doc(db, `users/${OWNER}/collections/priv`)));
  });

  it("a collectionGroup query filtered to isPublic==true is ALLOWED (the discovery feed)", async () => {
    await seed();
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertSucceeds(
      getDocs(
        query(collectionGroup(db, "collections"), where("isPublic", "==", true))
      )
    );
  });

  it("a bare collectionGroup query (no isPublic filter) is DENIED — no enumeration of private collections", async () => {
    await seed();
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(getDocs(collectionGroup(db, "collections")));
  });
});

describe("collections: person-specific viewer and editor grants", () => {
  const OWNER = "collection-owner";
  const VIEWER = "collection-viewer";
  const EDITOR = "collection-editor";
  const STRANGER = "collection-stranger";
  const collectionPath = `users/${OWNER}/collections/shared`;

  function userCtx(uid: string) {
    return testEnv.authenticatedContext(uid, {
      firebase: { sign_in_provider: "password" },
    });
  }

  async function seedSharedCollection() {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, collectionPath), {
        ownerId: OWNER,
        name: "Shared practice",
        isPublic: false,
        kind: "manual",
        sequenceIds: ["s1"],
        sequenceOwnerIds: { s1: OWNER },
        sequenceCount: 1,
      });
      await setDoc(doc(db, `${collectionPath}/shares/${VIEWER}`), {
        ownerId: OWNER,
        collectionId: "shared",
        recipientId: VIEWER,
        role: "viewer",
      });
      await setDoc(doc(db, `${collectionPath}/shares/${EDITOR}`), {
        ownerId: OWNER,
        collectionId: "shared",
        recipientId: EDITOR,
        role: "editor",
      });
    });
  }

  it("lets each recipient discover only their own share grant", async () => {
    await seedSharedCollection();
    const viewerDb = userCtx(VIEWER).firestore(SDK_SETTINGS);
    const viewerShares = await assertSucceeds(
      getDocs(
        query(
          collectionGroup(viewerDb, "shares"),
          where("recipientId", "==", VIEWER)
        )
      )
    );
    if (viewerShares.size !== 1) {
      throw new Error(
        `Expected one viewer share, received ${viewerShares.size}`
      );
    }

    const strangerDb = userCtx(STRANGER).firestore(SDK_SETTINGS);
    await assertFails(
      getDocs(
        query(
          collectionGroup(strangerDb, "shares"),
          where("recipientId", "==", VIEWER)
        )
      )
    );
  });

  it("lets viewers read the collection but not modify it", async () => {
    await seedSharedCollection();
    const db = userCtx(VIEWER).firestore(SDK_SETTINGS);
    await assertSucceeds(getDoc(doc(db, collectionPath)));
    await assertFails(updateDoc(doc(db, collectionPath), { name: "Nope" }));
  });

  it("lets editors change presentation fields", async () => {
    await seedSharedCollection();
    const db = userCtx(EDITOR).firestore(SDK_SETTINGS);
    await assertSucceeds(
      updateDoc(doc(db, collectionPath), {
        name: "Edited together",
        color: "#654321",
        updatedAt: new Date(),
      })
    );
  });

  it("keeps membership writes behind the validated callable boundary", async () => {
    await seedSharedCollection();
    const db = userCtx(EDITOR).firestore(SDK_SETTINGS);
    await assertFails(
      updateDoc(doc(db, collectionPath), {
        sequenceIds: ["s1", "private-victim-sequence"],
        sequenceOwnerIds: {
          s1: OWNER,
          "private-victim-sequence": STRANGER,
        },
        sequenceCount: 2,
        updatedAt: new Date(),
      })
    );
  });

  it("prevents editors from changing owner controls or deleting", async () => {
    await seedSharedCollection();
    const db = userCtx(EDITOR).firestore(SDK_SETTINGS);
    await assertFails(updateDoc(doc(db, collectionPath), { isPublic: true }));
    await assertFails(updateDoc(doc(db, collectionPath), { ownerId: EDITOR }));
    await assertFails(deleteDoc(doc(db, collectionPath)));
  });

  it("keeps grant writes behind the callable boundary", async () => {
    await seedSharedCollection();
    const ownerDb = userCtx(OWNER).firestore(SDK_SETTINGS);
    const viewerDb = userCtx(VIEWER).firestore(SDK_SETTINGS);
    await assertSucceeds(
      getDocs(collection(ownerDb, `${collectionPath}/shares`))
    );
    await assertFails(
      updateDoc(doc(ownerDb, `${collectionPath}/shares/${VIEWER}`), {
        role: "editor",
      })
    );
    await assertFails(
      deleteDoc(doc(viewerDb, `${collectionPath}/shares/${VIEWER}`))
    );
  });

  it("does not grant a signed-in stranger access", async () => {
    await seedSharedCollection();
    const db = userCtx(STRANGER).firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(db, collectionPath)));
  });
});

describe("public collection member queries", () => {
  const OWNER = "public-collection-owner";
  const sequencePath = `users/${OWNER}/sequences`;

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, `${sequencePath}/public-sequence`), {
        visibility: "public",
        word: "AB",
      });
      await setDoc(doc(db, `${sequencePath}/private-sequence`), {
        visibility: "private",
        word: "CD",
      });
      await setDoc(doc(db, "publicSequences/public-sequence"), {
        ownerId: OWNER,
        word: "AB",
      });
    });
  });

  it("uses the public mirror when an owner batch mixes visibility", async () => {
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);

    await assertFails(
      getDocs(
        query(
          collection(db, sequencePath),
          where(documentId(), "in", ["public-sequence", "private-sequence"])
        )
      )
    );

    const visible = await assertSucceeds(
      getDocs(
        query(
          collection(db, "publicSequences"),
          where("ownerId", "==", OWNER),
          where(documentId(), "in", ["public-sequence", "private-sequence"])
        )
      )
    );
    if (visible.size !== 1) {
      throw new Error(`Expected one public member, received ${visible.size}`);
    }
  });
});

describe("collections: publishing requires a full account (2026-07-18 hardening)", () => {
  it("an anonymous guest CANNOT create a collection with isPublic == true", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `users/${ANON_UID}/collections/pub`), {
        ownerId: ANON_UID,
        isPublic: true,
        name: "Guest attempt",
      })
    );
  });

  it("an anonymous guest CAN create a private collection (isPublic == false)", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `users/${ANON_UID}/collections/priv`), {
        ownerId: ANON_UID,
        isPublic: false,
        name: "Guest private",
      })
    );
  });

  it("an anonymous guest CANNOT convert an existing private collection to public", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await setDoc(doc(db, `users/${ANON_UID}/collections/c1`), {
      ownerId: ANON_UID,
      isPublic: false,
      name: "Guest folder",
    });
    await assertFails(
      setDoc(
        doc(db, `users/${ANON_UID}/collections/c1`),
        { isPublic: true },
        { merge: true }
      )
    );
  });

  it("a full user CAN publish their own collection", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `users/${FULL_UID}/collections/pub`), {
        ownerId: FULL_UID,
        isPublic: true,
        name: "Full user public",
      })
    );
  });

  it("a full user CAN edit a collection that stays public (isPublic untouched in the patch)", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await setDoc(doc(db, `users/${FULL_UID}/collections/pub2`), {
      ownerId: FULL_UID,
      isPublic: true,
      name: "Before rename",
    });
    await assertSucceeds(
      setDoc(
        doc(db, `users/${FULL_UID}/collections/pub2`),
        { name: "After rename" },
        { merge: true }
      )
    );
  });

  it("a full user CAN un-publish (isPublic true -> false) their own collection", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await setDoc(doc(db, `users/${FULL_UID}/collections/pub3`), {
      ownerId: FULL_UID,
      isPublic: true,
      name: "Going private",
    });
    await assertSucceeds(
      setDoc(
        doc(db, `users/${FULL_UID}/collections/pub3`),
        { isPublic: false },
        { merge: true }
      )
    );
  });
});

describe("legacy root /sequences and /collections (2026-07-18 hardening)", () => {
  it("an anonymous guest CANNOT create a root-level /sequences doc", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `sequences/legacy1`), { userId: ANON_UID, steps: [] })
    );
  });

  it("a full user CAN create a root-level /sequences doc", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `sequences/legacy2`), { userId: FULL_UID, steps: [] })
    );
  });

  it("root /sequences is NOT world-readable without isPublic (private doc denied to a stranger)", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(SDK_SETTINGS), `sequences/priv1`), {
        userId: FULL_UID,
        isPublic: false,
      });
    });
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(db, `sequences/priv1`)));
  });

  it("root /sequences IS readable when isPublic == true", async () => {
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await setDoc(doc(ctx.firestore(SDK_SETTINGS), `sequences/pub1`), {
        userId: FULL_UID,
        isPublic: true,
      });
    });
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertSucceeds(getDoc(doc(db, `sequences/pub1`)));
  });

  it("root /collections is fully closed (block deleted — default deny)", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `collections/c1`), { userId: FULL_UID, isPublic: true })
    );
  });
});

describe("physical-card instrumentation is private and server-written", () => {
  const SHORTCODE = "ABCD";
  const pointData = {
    printId: "print-abc",
    lat: 41.8781,
    lng: -87.6298,
    city: "Chicago",
    country: "US",
    timestamp: new Date(),
  };

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, "users", ADMIN_UID), {
        role: "admin",
      });
      await setDoc(
        doc(db, "shortcodes", SHORTCODE, "journeyPoints", "point1"),
        pointData
      );
    });
  });

  it("signed-out scanners cannot read historical journey points", async () => {
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(
      getDocs(collection(db, "shortcodes", SHORTCODE, "journeyPoints"))
    );
  });

  it("browsers cannot create journey points or scan events", async () => {
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(
      addDoc(
        collection(db, "shortcodes", SHORTCODE, "journeyPoints"),
        pointData
      )
    );
    await assertFails(
      addDoc(collection(db, "shortcodes", SHORTCODE, "scanEvents"), {
        printId: "spoofed",
        timestamp: new Date(),
      })
    );
  });

  it("full users cannot bypass server ingestion", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertFails(
      addDoc(collection(db, "shortcodes", SHORTCODE, "scanEvents"), {
        printId: "spoofed",
        timestamp: new Date(),
      })
    );
  });

  it("admins can inspect private scan source data but cannot mutate it from a browser", async () => {
    const db = adminCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      getDocs(collection(db, "shortcodes", SHORTCODE, "journeyPoints"))
    );
    await assertFails(
      setDoc(
        doc(db, "shortcodes", SHORTCODE, "journeyPoints", "point1"),
        { printId: "updated" },
        { merge: true }
      )
    );
    await assertFails(
      deleteDoc(doc(db, "shortcodes", SHORTCODE, "journeyPoints", "point1"))
    );
  });

  it("keeps print runs and physical-card inventory admin-readable and browser-write-closed", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, "cardPrintRuns", "run1"), { status: "ready" });
      await setDoc(doc(db, "physicalCards", "card1"), {
        printRunId: "run1",
      });
    });

    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    const full = fullCtx().firestore(SDK_SETTINGS);
    const admin = adminCtx().firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(signedOut, "physicalCards", "card1")));
    await assertFails(getDoc(doc(full, "cardPrintRuns", "run1")));
    await assertSucceeds(getDoc(doc(admin, "physicalCards", "card1")));
    await assertSucceeds(getDoc(doc(admin, "cardPrintRuns", "run1")));
    await assertFails(
      setDoc(doc(full, "physicalCards", "fake"), {
        printRunId: "run1",
      })
    );
  });
});

describe("Instagram custom-auth handshake", () => {
  const STATE = "state-doc";

  beforeEach(async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      const db = context.firestore(SDK_SETTINGS);
      await setDoc(doc(db, "instagramOAuthStates", STATE), {
        requesterUid: ANON_UID,
        status: "pending",
      });
      await setDoc(doc(db, "instagramAuthLinks", "instagram_123"), {
        uid: ANON_UID,
        instagramUserId: "123",
      });
      await setDoc(
        doc(db, "instagramDataDeletionRequests", "confirmation-code"),
        { status: "complete" }
      );
    });
  });

  it("lets the initiating session watch its exact state document", async () => {
    await assertSucceeds(
      getDoc(
        doc(anonCtx().firestore(SDK_SETTINGS), "instagramOAuthStates", STATE)
      )
    );
  });

  it("keeps OAuth state private from other and signed-out clients", async () => {
    const other = testEnv
      .authenticatedContext("other-user")
      .firestore(SDK_SETTINGS);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(other, "instagramOAuthStates", STATE)));
    await assertFails(getDoc(doc(signedOut, "instagramOAuthStates", STATE)));
  });

  it("denies all client writes and identity-link reads", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(
        doc(db, "instagramOAuthStates", STATE),
        { requesterUid: ANON_UID, status: "complete" },
        { merge: true }
      )
    );
    await assertFails(getDoc(doc(db, "instagramAuthLinks", "instagram_123")));
    await assertFails(
      getDoc(doc(db, "instagramDataDeletionRequests", "confirmation-code"))
    );
  });
});

describe("messaging attachments", () => {
  const SENDER = "message-sender";
  const RECIPIENT = "message-recipient";
  const OUTSIDER = "message-outsider";
  const CONVERSATION = "conversation-1";

  function messageCtx(uid: string) {
    return testEnv.authenticatedContext(uid, {
      firebase: { sign_in_provider: "password" },
    });
  }

  async function seedConversation() {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(SDK_SETTINGS), `conversations/${CONVERSATION}`),
        {
          type: "direct",
          participants: [SENDER, RECIPIENT],
          participantInfo: {
            [SENDER]: { userId: SENDER, displayName: "Sender" },
            [RECIPIENT]: { userId: RECIPIENT, displayName: "Recipient" },
          },
          unreadCount: { [SENDER]: 0, [RECIPIENT]: 0 },
        }
      );
    });
  }

  async function seedMessage(
    options: {
      id?: string;
      content?: string;
      attachments?: Array<Record<string, unknown>> | null;
      editHistory?: Array<{ content: string; editedAt: Date }> | null;
      isDeleted?: boolean;
    } = {}
  ) {
    const {
      id = "message-1",
      content = "Original message",
      attachments = null,
      editHistory = null,
      isDeleted = false,
    } = options;

    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(
          context.firestore(SDK_SETTINGS),
          `conversations/${CONVERSATION}/messages/${id}`
        ),
        {
          senderId: SENDER,
          senderName: "Sender",
          content,
          createdAt: new Date("2026-07-31T12:00:00Z"),
          readBy: [SENDER],
          attachments,
          editHistory,
          isDeleted,
        }
      );
    });
  }

  function messageRef(uid: string, id = "message-1") {
    return doc(
      messageCtx(uid).firestore(SDK_SETTINGS),
      `conversations/${CONVERSATION}/messages/${id}`
    );
  }

  it("keeps direct-message membership immutable", async () => {
    await seedConversation();
    const conversationRef = doc(
      messageCtx(SENDER).firestore(SDK_SETTINGS),
      `conversations/${CONVERSATION}`
    );

    await assertFails(
      updateDoc(conversationRef, { participants: [SENDER, OUTSIDER] })
    );
    await assertSucceeds(
      updateDoc(conversationRef, { [`unreadCount.${SENDER}`]: 0 })
    );
  });

  it("allows client sequence messages but reserves image messages for the callable", async () => {
    await seedConversation();
    const messages = collection(
      messageCtx(SENDER).firestore(SDK_SETTINGS),
      `conversations/${CONVERSATION}/messages`
    );
    const base = {
      senderId: SENDER,
      senderName: "Sender",
      content: "",
      readBy: [SENDER],
    };

    await assertSucceeds(
      addDoc(messages, {
        ...base,
        attachments: [{ type: "sequence", url: "/sequence/raw%3Atest" }],
      })
    );
    await assertFails(
      addDoc(messages, {
        ...base,
        attachments: [
          { type: "image", storagePath: "message-images/fake/fake/fake.webp" },
        ],
      })
    );
  });

  it("accepts canonical replies and rejects forged reply previews", async () => {
    await seedConversation();
    await seedMessage();
    const messages = collection(
      messageCtx(SENDER).firestore(SDK_SETTINGS),
      `conversations/${CONVERSATION}/messages`
    );
    const base = {
      senderId: SENDER,
      senderName: "Sender",
      content: "This answers the original",
      readBy: [SENDER],
      attachments: null,
    };
    const canonicalReply = {
      messageId: "message-1",
      senderId: SENDER,
      senderName: "Sender",
      content: "Original message",
    };

    await assertSucceeds(
      addDoc(messages, { ...base, replyTo: canonicalReply })
    );
    await assertFails(
      addDoc(messages, {
        ...base,
        replyTo: { ...canonicalReply, content: "Fabricated quote" },
      })
    );
    await assertFails(
      addDoc(messages, {
        ...base,
        replyTo: { ...canonicalReply, messageId: "missing-message" },
      })
    );
  });

  it("keeps attachment context tied to the original message", async () => {
    await seedConversation();
    await seedMessage({
      content: "",
      attachments: [{ type: "sequence", url: "/q/AB3D" }],
    });
    const messages = collection(
      messageCtx(SENDER).firestore(SDK_SETTINGS),
      `conversations/${CONVERSATION}/messages`
    );
    const base = {
      senderId: SENDER,
      senderName: "Sender",
      content: "Replying to the sequence",
      readBy: [SENDER],
      attachments: null,
    };
    const replyTo = {
      messageId: "message-1",
      senderId: SENDER,
      senderName: "Sender",
      content: "",
      attachmentType: "sequence",
    };

    await assertSucceeds(addDoc(messages, { ...base, replyTo }));
    await assertFails(
      addDoc(messages, {
        ...base,
        replyTo: { ...replyTo, attachmentType: "image" },
      })
    );
  });

  it("lets the sender edit text while appending the previous version", async () => {
    await seedConversation();
    await seedMessage();
    const editedAt = new Date("2026-07-31T12:05:00Z");

    await assertSucceeds(
      updateDoc(messageRef(SENDER), {
        content: "Corrected message",
        editedAt,
        editHistory: [{ content: "Original message", editedAt }],
      })
    );

    await assertFails(
      updateDoc(messageRef(RECIPIENT), {
        content: "Recipient rewrite",
        editedAt,
        editHistory: [{ content: "Original message", editedAt }],
      })
    );
  });

  it("keeps edit history append-only", async () => {
    await seedConversation();
    const firstEditAt = new Date("2026-07-31T12:05:00Z");
    await seedMessage({
      content: "Second version",
      editHistory: [{ content: "Original message", editedAt: firstEditAt }],
    });
    const secondEditAt = new Date("2026-07-31T12:10:00Z");

    await assertSucceeds(
      updateDoc(messageRef(SENDER), {
        content: "Final version",
        editedAt: secondEditAt,
        editHistory: [
          { content: "Original message", editedAt: firstEditAt },
          { content: "Second version", editedAt: secondEditAt },
        ],
      })
    );

    await seedMessage({
      id: "message-2",
      content: "Second version",
      editHistory: [{ content: "Original message", editedAt: firstEditAt }],
    });
    await assertFails(
      updateDoc(messageRef(SENDER, "message-2"), {
        content: "History rewrite",
        editedAt: secondEditAt,
        editHistory: [
          { content: "Fabricated original", editedAt: firstEditAt },
          { content: "Second version", editedAt: secondEditAt },
        ],
      })
    );
  });

  it("rejects empty plain-text edits but allows clearing an attachment caption", async () => {
    await seedConversation();
    await seedMessage();
    const editedAt = new Date("2026-07-31T12:05:00Z");

    await assertFails(
      updateDoc(messageRef(SENDER), {
        content: "",
        editedAt,
        editHistory: [{ content: "Original message", editedAt }],
      })
    );
    await assertFails(
      updateDoc(messageRef(SENDER), {
        content: "x".repeat(2001),
        editedAt,
        editHistory: [{ content: "Original message", editedAt }],
      })
    );

    await seedMessage({
      id: "message-2",
      content: "Photo caption",
      attachments: [{ type: "image", storagePath: "message-images/x.webp" }],
    });
    await assertSucceeds(
      updateDoc(messageRef(SENDER, "message-2"), {
        content: "",
        editedAt,
        editHistory: [{ content: "Photo caption", editedAt }],
      })
    );
  });

  it("allows the fixed delete tombstone and prevents restoring deleted messages", async () => {
    await seedConversation();
    await seedMessage();

    await assertSucceeds(
      updateDoc(messageRef(SENDER), {
        content: "[Message deleted]",
        isDeleted: true,
      })
    );

    const editedAt = new Date("2026-07-31T12:05:00Z");
    await assertFails(
      updateDoc(messageRef(SENDER), {
        content: "Restored message",
        editedAt,
        editHistory: [{ content: "[Message deleted]", editedAt }],
      })
    );
    await assertFails(
      updateDoc(messageRef(SENDER), {
        content: "Restored message",
        isDeleted: false,
      })
    );
  });

  it("lets only participants create valid staging images", async () => {
    await seedConversation();
    const path = `message-image-staging/${SENDER}/${CONVERSATION}/message-1/attachment-1`;
    const senderRef = ref(messageCtx(SENDER).storage(), path);
    const outsiderRef = ref(messageCtx(OUTSIDER).storage(), path);
    const anonymousRef = ref(
      testEnv
        .authenticatedContext(SENDER, {
          firebase: { sign_in_provider: "anonymous" },
        })
        .storage(),
      `message-image-staging/${SENDER}/${CONVERSATION}/message-1/anonymous`
    );

    await assertSucceeds(
      uploadBytes(senderRef, new Uint8Array([1, 2, 3]), {
        contentType: "image/png",
      })
    );
    await assertFails(
      uploadBytes(outsiderRef, new Uint8Array([1, 2, 3]), {
        contentType: "image/png",
      })
    );
    await assertFails(
      uploadBytes(anonymousRef, new Uint8Array([1, 2, 3]), {
        contentType: "image/png",
      })
    );
  });

  it("rejects unsupported, oversized, and overwrite attempts in staging", async () => {
    await seedConversation();
    const storage = messageCtx(SENDER).storage();
    const validRef = ref(
      storage,
      `message-image-staging/${SENDER}/${CONVERSATION}/message-1/valid`
    );
    const wrongTypeRef = ref(
      storage,
      `message-image-staging/${SENDER}/${CONVERSATION}/message-1/wrong-type`
    );
    const oversizedRef = ref(
      storage,
      `message-image-staging/${SENDER}/${CONVERSATION}/message-1/oversized`
    );

    await assertFails(
      uploadBytes(wrongTypeRef, new Uint8Array([1]), {
        contentType: "image/gif",
      })
    );
    await assertFails(
      uploadBytes(oversizedRef, new Uint8Array(10 * 1024 * 1024 + 1), {
        contentType: "image/jpeg",
      })
    );
    await assertSucceeds(
      uploadBytes(validRef, new Uint8Array([1]), { contentType: "image/webp" })
    );
    await assertFails(
      uploadBytes(validRef, new Uint8Array([2]), { contentType: "image/webp" })
    );
  });

  it("allows exact final-image reads for participants without allowing listing", async () => {
    await seedConversation();
    const path = `message-images/${CONVERSATION}/message-1/attachment-1.webp`;
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await uploadBytes(
        ref(context.storage(), path),
        new Uint8Array([4, 5, 6]),
        {
          contentType: "image/webp",
        }
      );
    });

    await assertSucceeds(getBytes(ref(messageCtx(RECIPIENT).storage(), path)));
    await assertFails(getBytes(ref(messageCtx(OUTSIDER).storage(), path)));
    await assertFails(
      listAll(
        ref(messageCtx(RECIPIENT).storage(), `message-images/${CONVERSATION}`)
      )
    );
  });
});

describe("generator setups: public saved configs", () => {
  const setupPath = (uid: string, id = "s1") =>
    `users/${uid}/generatorSetups/${id}`;
  const READER_UID = "setup-reader-1";

  function readerCtx() {
    return testEnv.authenticatedContext(READER_UID, {
      firebase: { sign_in_provider: "password" },
    });
  }

  async function seedSetup(
    uid: string,
    id: string,
    data: Record<string, unknown>
  ) {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), setupPath(uid, id)), data);
    });
  }

  const PUBLIC_SETUP = { name: "Setup 1", config: { level: 1 }, isPublic: true };

  it("lets a full owner create, read, update, and delete a public setup", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(setDoc(doc(db, setupPath(FULL_UID)), PUBLIC_SETUP));
    await assertSucceeds(getDoc(doc(db, setupPath(FULL_UID))));
    await assertSucceeds(
      updateDoc(doc(db, setupPath(FULL_UID)), { name: "Renamed" })
    );
    await assertSucceeds(deleteDoc(doc(db, setupPath(FULL_UID))));
  });

  it("denies an anonymous owner creating a setup", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertFails(setDoc(doc(db, setupPath(ANON_UID)), PUBLIC_SETUP));
  });

  it("denies creating or updating a setup that is not public", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, setupPath(FULL_UID, "no-flag")), {
        name: "Setup 1",
        config: {},
      })
    );
    await assertFails(
      setDoc(doc(db, setupPath(FULL_UID, "false-flag")), {
        name: "Setup 1",
        config: {},
        isPublic: false,
      })
    );
    await seedSetup(FULL_UID, "s1", PUBLIC_SETUP);
    await assertFails(
      updateDoc(doc(db, setupPath(FULL_UID)), { isPublic: false })
    );
  });

  it("lets anyone read a public setup and run the public collection-group query", async () => {
    await seedSetup(FULL_UID, "s1", PUBLIC_SETUP);
    const reader = readerCtx().firestore(SDK_SETTINGS);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);

    await assertSucceeds(getDoc(doc(reader, setupPath(FULL_UID))));
    await assertSucceeds(getDoc(doc(signedOut, setupPath(FULL_UID))));
    await assertSucceeds(
      getDocs(
        query(
          collectionGroup(reader, "generatorSetups"),
          where("isPublic", "==", true),
          orderBy("createdAt", "desc")
        )
      )
    );
  });

  it("denies a bare collection-group query and reads of a non-public doc", async () => {
    await seedSetup(FULL_UID, "legacy", { name: "Legacy", config: {} });
    const reader = readerCtx().firestore(SDK_SETTINGS);

    await assertFails(getDocs(collectionGroup(reader, "generatorSetups")));
    await assertFails(getDoc(doc(reader, setupPath(FULL_UID, "legacy"))));
  });

  it("denies another user writing a setup", async () => {
    await seedSetup(FULL_UID, "s1", PUBLIC_SETUP);
    const reader = readerCtx().firestore(SDK_SETTINGS);

    await assertFails(
      setDoc(doc(reader, setupPath(FULL_UID, "intruder")), PUBLIC_SETUP)
    );
    await assertFails(
      updateDoc(doc(reader, setupPath(FULL_UID)), { name: "Changed" })
    );
    await assertFails(deleteDoc(doc(reader, setupPath(FULL_UID))));
  });

  it("lets the owner merge isPublic onto a legacy doc", async () => {
    await seedSetup(FULL_UID, "legacy", { name: "Legacy", config: {} });
    const db = fullCtx().firestore(SDK_SETTINGS);

    await assertSucceeds(
      setDoc(
        doc(db, setupPath(FULL_UID, "legacy")),
        { name: "Renamed", isPublic: true },
        { merge: true }
      )
    );
  });

  it("lets the owner rename merge on an existing public doc without resending config", async () => {
    await seedSetup(FULL_UID, "s1", PUBLIC_SETUP);
    const db = fullCtx().firestore(SDK_SETTINGS);

    await assertSucceeds(
      setDoc(
        doc(db, setupPath(FULL_UID)),
        { name: "Renamed", isPublic: true },
        { merge: true }
      )
    );
  });

  it("denies creating a setup with a non-boolean isPublic, a bad name, or a non-map config", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);

    await assertFails(
      setDoc(doc(db, setupPath(FULL_UID, "bad-isPublic-number")), {
        name: "Setup",
        config: {},
        isPublic: 1,
      })
    );
    await assertFails(
      setDoc(doc(db, setupPath(FULL_UID, "bad-isPublic-string")), {
        name: "Setup",
        config: {},
        isPublic: "true",
      })
    );
    await assertFails(
      setDoc(doc(db, setupPath(FULL_UID, "bad-name-number")), {
        name: 42,
        config: {},
        isPublic: true,
      })
    );
    await assertFails(
      setDoc(doc(db, setupPath(FULL_UID, "bad-name-too-long")), {
        name: "a".repeat(61),
        config: {},
        isPublic: true,
      })
    );
    await assertFails(
      setDoc(doc(db, setupPath(FULL_UID, "bad-config-string")), {
        name: "Setup",
        config: "nope",
        isPublic: true,
      })
    );
    await assertSucceeds(
      setDoc(doc(db, setupPath(FULL_UID, "max-length-name")), {
        name: "a".repeat(60),
        config: {},
        isPublic: true,
      })
    );
  });

  it("lets a non-owner list public setups filtered by isPublic, denies an unfiltered list", async () => {
    await seedSetup(FULL_UID, "s1", PUBLIC_SETUP);
    const reader = readerCtx().firestore(SDK_SETTINGS);

    await assertSucceeds(
      getDocs(
        query(
          collection(reader, `users/${FULL_UID}/generatorSetups`),
          where("isPublic", "==", true)
        )
      )
    );
    await assertFails(
      getDocs(collection(reader, `users/${FULL_UID}/generatorSetups`))
    );
  });

  it("lets a signed-out client run the public collection-group query and get a public setup", async () => {
    await seedSetup(FULL_UID, "s1", PUBLIC_SETUP);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);

    await assertSucceeds(
      getDocs(
        query(
          collectionGroup(signedOut, "generatorSetups"),
          where("isPublic", "==", true),
          orderBy("createdAt", "desc")
        )
      )
    );
    await assertSucceeds(getDoc(doc(signedOut, setupPath(FULL_UID))));
  });

  it("lets an admin preview but not mutate another user's setups", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), `users/${ADMIN_UID}`), {
        role: "admin",
      });
    });
    await seedSetup(FULL_UID, "legacy", { name: "Legacy", config: {} });
    const admin = adminCtx().firestore(SDK_SETTINGS);

    await assertSucceeds(getDoc(doc(admin, setupPath(FULL_UID, "legacy"))));
    await assertFails(
      updateDoc(doc(admin, setupPath(FULL_UID, "legacy")), { name: "Changed" })
    );
  });
});

describe("media composition presets: private reusable layouts", () => {
  const presetPath = (uid: string, id = "preset-1") =>
    `users/${uid}/mediaCompositionPresets/${id}`;

  it("lets an owner create, read, update, and delete a layout", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, presetPath(FULL_UID)), {
        name: "Vertical breakdown",
        updatedAt: 1,
      })
    );
    await assertSucceeds(getDoc(doc(db, presetPath(FULL_UID))));
    await assertSucceeds(
      updateDoc(doc(db, presetPath(FULL_UID)), { updatedAt: 2 })
    );
    await assertSucceeds(deleteDoc(doc(db, presetPath(FULL_UID))));
  });

  it("keeps layouts private to their owner", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), presetPath(FULL_UID)), {
        name: "Private layout",
        updatedAt: 1,
      });
    });

    const outsider = anonCtx().firestore(SDK_SETTINGS);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(outsider, presetPath(FULL_UID))));
    await assertFails(
      setDoc(doc(outsider, presetPath(FULL_UID)), { name: "Changed" })
    );
    await assertFails(getDoc(doc(signedOut, presetPath(FULL_UID))));
  });
});

describe("compositions: private Arrange layouts that Studio opens", () => {
  const compositionsPath = (uid: string) => `users/${uid}/compositions`;
  const compositionPath = (uid: string, id = "comp-1") =>
    `${compositionsPath(uid)}/${id}`;

  it("lets an owner list, save, favorite, and delete a composition", async () => {
    const db = fullCtx().firestore(SDK_SETTINGS);
    // The sync's own query: every composition, newest first.
    await assertSucceeds(
      getDocs(
        query(
          collection(db, compositionsPath(FULL_UID)),
          orderBy("updatedAt", "desc")
        )
      )
    );
    await assertSucceeds(
      setDoc(
        doc(db, compositionPath(FULL_UID)),
        { id: "comp-1", name: "Mandala", updatedAt: "2026-10-10T00:00:00Z" },
        { merge: true }
      )
    );
    await assertSucceeds(
      setDoc(
        doc(db, compositionPath(FULL_UID)),
        { isFavorite: true },
        { merge: true }
      )
    );
    await assertSucceeds(deleteDoc(doc(db, compositionPath(FULL_UID))));
  });

  it("lets a guest account sync its own compositions", async () => {
    const db = anonCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, compositionPath(ANON_UID)), { name: "Guest layout" })
    );
    await assertSucceeds(getDocs(collection(db, compositionsPath(ANON_UID))));
  });

  it("keeps compositions private to their owner", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), compositionPath(FULL_UID)), {
        name: "Private layout",
      });
    });

    const outsider = anonCtx().firestore(SDK_SETTINGS);
    const signedOut = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(getDoc(doc(outsider, compositionPath(FULL_UID))));
    await assertFails(
      getDocs(collection(outsider, compositionsPath(FULL_UID)))
    );
    await assertFails(
      setDoc(doc(outsider, compositionPath(FULL_UID)), { name: "Changed" })
    );
    await assertFails(deleteDoc(doc(outsider, compositionPath(FULL_UID))));
    await assertFails(getDoc(doc(signedOut, compositionPath(FULL_UID))));
  });
});

describe("software history submissions", () => {
  const submission = {
    name: "SpiroAnim",
    url: "https://example.com/spiroanim",
    notes: "Early flow arts software",
    source: "roots-software",
  };

  it("denies direct browser writes for every visitor role", async () => {
    const databases = [
      testEnv.unauthenticatedContext().firestore(SDK_SETTINGS),
      anonCtx().firestore(SDK_SETTINGS),
      fullCtx().firestore(SDK_SETTINGS),
      adminCtx().firestore(SDK_SETTINGS),
    ];

    for (const db of databases) {
      await assertFails(
        addDoc(collection(db, "software_submissions"), submission)
      );
    }
  });

  it("keeps server-created submissions private to admins", async () => {
    const path = "software_submissions/submission-1";
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(), path), submission);
    });

    await assertSucceeds(getDoc(doc(adminCtx().firestore(SDK_SETTINGS), path)));
    await assertFails(
      getDoc(
        doc(testEnv.unauthenticatedContext().firestore(SDK_SETTINGS), path)
      )
    );
    await assertFails(getDoc(doc(fullCtx().firestore(SDK_SETTINGS), path)));
  });
});

describe("shop waitlist: only the form's own fields", () => {
  it("accepts exactly what waitlist.ts sends, signed out", async () => {
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertSucceeds(
      addDoc(collection(db, "shop_waitlist"), {
        email: "person@example.com",
        createdAt: serverTimestamp(),
        source: "shop-product-poi-set",
      })
    );
  });

  it("refuses extra keys, a forged createdAt and an oversized source", async () => {
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(
      addDoc(collection(db, "shop_waitlist"), {
        email: "person@example.com",
        junkPayload: "x".repeat(50_000),
      })
    );
    await assertFails(
      addDoc(collection(db, "shop_waitlist"), {
        email: "person@example.com",
        createdAt: "x".repeat(10_000),
      })
    );
    await assertFails(
      addDoc(collection(db, "shop_waitlist"), {
        email: "person@example.com",
        source: "x".repeat(201),
      })
    );
  });
});

describe("error telemetry: the reporter's shape only", () => {
  const path = "errorTelemetry/2026-12-05_abcdef12";

  function firstReport(overrides: Record<string, unknown> = {}) {
    return {
      key: "Thumbnail didn't load::browse::load-thumbnail",
      message: "Thumbnail didn't load",
      technicalDetails: null,
      module: "browse",
      action: "load-thumbnail",
      severity: "warning",
      count: 1,
      firstSeen: serverTimestamp(),
      lastSeen: serverTimestamp(),
      lastStack: "Error: HTTP 404\n    at download (cloud-thumbnail-cache.ts)",
      lastAdditionalData: { path: "thumbnails/gallery/staff/x.webp" },
      firstUserId: null,
      lastUserId: null,
      userAgent: "Mozilla/5.0",
      resolved: false,
      ...overrides,
    };
  }

  it("lets a signed-out reporter create the first report and count a recurrence", async () => {
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertSucceeds(setDoc(doc(db, path), firstReport()));
    await assertSucceeds(
      updateDoc(doc(db, path), {
        count: increment(1),
        lastSeen: serverTimestamp(),
        lastStack: null,
        lastAdditionalData: null,
        lastUserId: ANON_UID,
      })
    );
  });

  it("refuses unknown keys, oversized text and a forged count on create", async () => {
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, path), firstReport({ junkPayload: "x".repeat(50_000) }))
    );
    await assertFails(
      setDoc(doc(db, path), firstReport({ message: "x".repeat(8001) }))
    );
    await assertFails(setDoc(doc(db, path), firstReport({ count: 999 })));
    await assertFails(setDoc(doc(db, path), firstReport({ resolved: true })));
  });

  it("refuses a stranger rewriting an existing report", async () => {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), path), {
        ...firstReport(),
        count: 12,
        firstSeen: new Date(),
        lastSeen: new Date(),
      });
    });
    const db = testEnv.unauthenticatedContext().firestore(SDK_SETTINGS);
    await assertFails(
      updateDoc(doc(db, path), { message: "overwritten", count: 13 })
    );
    await assertFails(updateDoc(doc(db, path), { count: 0 }));
    await assertFails(updateDoc(doc(db, path), { resolved: true }));
    await assertFails(getDoc(doc(db, path)));
  });
});

describe("shared render caches: first writer wins", () => {
  const WEBP = { contentType: "image/webp" } as const;
  const paths = [
    "thumbnails/gallery/staff/ABCD_public-1_r3_dark.webp",
    "thumbnails/staff/ABCD_dark.webp",
  ];

  it("lets a guest renderer upload a thumbnail nobody has made yet", async () => {
    for (const path of paths) {
      await assertSucceeds(
        uploadBytes(ref(anonCtx().storage(), path), new Uint8Array([1]), WEBP)
      );
    }
  });

  it("refuses another visitor replacing an existing thumbnail; admins still can", async () => {
    for (const path of paths) {
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await uploadBytes(
          ref(context.storage(), path),
          new Uint8Array([1, 1]),
          WEBP
        );
      });
      await assertFails(
        uploadBytes(ref(anonCtx().storage(), path), new Uint8Array([9]), WEBP)
      );
      await assertFails(
        uploadBytes(ref(fullCtx().storage(), path), new Uint8Array([9]), WEBP)
      );
      await assertFails(deleteObject(ref(fullCtx().storage(), path)));
      await assertSucceeds(
        uploadBytes(ref(adminCtx().storage(), path), new Uint8Array([2]), WEBP)
      );
      await assertSucceeds(
        getBytes(ref(testEnv.unauthenticatedContext().storage(), path))
      );
    }
  });

  it("keeps the type and size guards on a first upload", async () => {
    const path = paths[0]!;
    await assertFails(
      uploadBytes(ref(anonCtx().storage(), path), new Uint8Array([1]), {
        contentType: "text/html",
      })
    );
    await assertFails(
      uploadBytes(ref(anonCtx().storage(), path), new Uint8Array(500 * 1024), WEBP)
    );
  });
});

describe("legacy per-user thumbnails and animations: write-closed", () => {
  it("refuses uploads even by the owner, and keeps old objects readable", async () => {
    for (const prefix of ["thumbnails", "animations"]) {
      const path = `users/${FULL_UID}/${prefix}/seq-1/file.html`;
      await assertFails(
        uploadBytes(ref(fullCtx().storage(), path), new Uint8Array([1]), {
          contentType: "text/html",
        })
      );
      await assertFails(
        uploadBytes(
          ref(anonCtx().storage(), `users/${ANON_UID}/${prefix}/x/a.webp`),
          new Uint8Array([1]),
          { contentType: "image/webp" }
        )
      );
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await uploadBytes(ref(context.storage(), path), new Uint8Array([1]), {
          contentType: "image/webp",
        });
      });
      await assertSucceeds(
        getBytes(ref(testEnv.unauthenticatedContext().storage(), path))
      );
    }
  });
});

describe("creator visibility and moderation", () => {
  async function seed(extra: Record<string, unknown> = {}) {
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(doc(context.firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
        publicProfileVersion: 2,
        displayName: "Full User",
        ...extra,
      });
    });
  }

  it("lets an owner choose isHidden, as a boolean only", async () => {
    await seed();
    const ref = doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`);
    await assertSucceeds(updateDoc(ref, { isHidden: true }));
    await assertSucceeds(updateDoc(ref, { isHidden: false }));
    await assertFails(updateDoc(ref, { isHidden: "yes" }));
  });

  it("never lets an owner write isDisabled, isAdmin or role", async () => {
    await seed();
    const ref = doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`);
    await assertFails(updateDoc(ref, { isDisabled: false }));
    await assertFails(updateDoc(ref, { isDisabled: true }));
    await assertFails(updateDoc(ref, { isAdmin: true }));
    await assertFails(updateDoc(ref, { role: "admin" }));
  });

  it("does not let an owner clear their own isDisabled", async () => {
    await seed({ isDisabled: true });
    const ref = doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`);
    await assertFails(updateDoc(ref, { isDisabled: false }));
  });

  it("does not let a disabled owner delete the profile; an admin still can", async () => {
    await seed({ isDisabled: true });
    await assertFails(
      deleteDoc(doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`))
    );
    await assertSucceeds(
      deleteDoc(doc(adminCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`))
    );
  });

  it("still lets an owner in good standing delete the profile", async () => {
    await seed();
    await assertSucceeds(
      deleteDoc(doc(fullCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`))
    );
  });

  it("lets an admin write isDisabled and nobody else's profile", async () => {
    await seed();
    await assertSucceeds(
      updateDoc(doc(adminCtx().firestore(SDK_SETTINGS), `users/${FULL_UID}`), {
        isDisabled: true,
      })
    );
    const stranger = testEnv
      .authenticatedContext("stranger", {
        firebase: { sign_in_provider: "password" },
      })
      .firestore(SDK_SETTINGS);
    await assertFails(
      updateDoc(doc(stranger, `users/${FULL_UID}`), { isHidden: true })
    );
  });

  it("keeps a hidden or disabled person's map pin private", async () => {
    const pin = {
      userId: FULL_UID,
      city: "Chicago",
      cityCenterCoordinates: { lat: 41.88, lng: -87.63 },
      visibility: "public",
    };
    const ref = () =>
      doc(fullCtx().firestore(SDK_SETTINGS), `userLocations/${FULL_UID}`);

    for (const flag of [{ isHidden: true }, { isDisabled: true }]) {
      await seed(flag);
      await assertFails(setDoc(ref(), pin));
      await assertSucceeds(setDoc(ref(), { ...pin, visibility: "private" }));
    }

    // Only the server sets the hiddenByFlag mark; an owner may keep or drop it.
    await seed();
    await assertFails(setDoc(ref(), { ...pin, hiddenByFlag: true }));
    await testEnv.withSecurityRulesDisabled(async (context) => {
      await setDoc(
        doc(context.firestore(SDK_SETTINGS), `userLocations/${FULL_UID}`),
        { ...pin, visibility: "private", hiddenByFlag: true }
      );
    });
    await assertSucceeds(
      setDoc(ref(), { ...pin, visibility: "private", hiddenByFlag: true })
    );
    await assertSucceeds(setDoc(ref(), pin));
  });

  it("lets a hidden or disabled person save a private pin with the mark", async () => {
    // saveCity writes the mark itself while the person is unlisted, so the
    // trigger can make the pin public again once they come back.
    const pin = {
      userId: FULL_UID,
      city: "Chicago",
      cityCenterCoordinates: { lat: 41.88, lng: -87.63 },
      visibility: "private",
      hiddenByFlag: true,
    };
    const ref = () =>
      doc(fullCtx().firestore(SDK_SETTINGS), `userLocations/${FULL_UID}`);

    for (const flag of [{ isHidden: true }, { isDisabled: true }]) {
      await seed(flag);
      await testEnv.withSecurityRulesDisabled(async (context) => {
        await deleteDoc(
          doc(context.firestore(SDK_SETTINGS), `userLocations/${FULL_UID}`)
        );
      });
      // Create, then a city change on the same document.
      await assertSucceeds(setDoc(ref(), pin));
      await assertSucceeds(setDoc(ref(), { ...pin, city: "Denver" }));
      // Still never public while unlisted, with or without the mark.
      await assertFails(setDoc(ref(), { ...pin, visibility: "public" }));
      await assertFails(
        setDoc(ref(), { ...pin, visibility: "public", hiddenByFlag: false })
      );
    }
  });

  it("refuses the mark from a listed owner", async () => {
    await seed();
    const ref = doc(
      fullCtx().firestore(SDK_SETTINGS),
      `userLocations/${FULL_UID}`
    );
    const pin = {
      userId: FULL_UID,
      city: "Chicago",
      cityCenterCoordinates: { lat: 41.88, lng: -87.63 },
      visibility: "private",
    };
    await assertFails(setDoc(ref, { ...pin, hiddenByFlag: true }));
    await assertSucceeds(setDoc(ref, pin));
    await assertFails(setDoc(ref, { ...pin, hiddenByFlag: true }));
  });

  it("refuses follow writes from a disabled account", async () => {
    await seed({ isDisabled: true });
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertFails(
      setDoc(doc(db, `users/${FULL_UID}/following/target`), { createdAt: 1 })
    );
    await assertFails(
      setDoc(doc(db, `users/target/followers/${FULL_UID}`), { createdAt: 1 })
    );
  });

  it("still lets a hidden account follow", async () => {
    await seed({ isHidden: true });
    const db = fullCtx().firestore(SDK_SETTINGS);
    await assertSucceeds(
      setDoc(doc(db, `users/${FULL_UID}/following/target`), { createdAt: 1 })
    );
    await assertSucceeds(
      setDoc(doc(db, `users/target/followers/${FULL_UID}`), { createdAt: 1 })
    );
  });
});
