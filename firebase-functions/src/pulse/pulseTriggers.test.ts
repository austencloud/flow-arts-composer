/**
 * Pulse content and submission pushes: every owner pages at most once per
 * window, guests also share one window, and a submitted link never rides in the
 * push. Runs the real trigger handlers against an in-memory Firestore.
 */

const docs = new Map<string, Record<string, unknown>>();
/** Bumped on every write, so a transaction can tell its read went stale. */
const versions = new Map<string, number>();
const getUser = jest.fn();

type Ref = ReturnType<typeof docRef>;

function write(path: string, value: Record<string, unknown>, merge?: boolean) {
  docs.set(path, merge ? { ...(docs.get(path) ?? {}), ...value } : value);
  versions.set(path, (versions.get(path) ?? 0) + 1);
}

function docRef(path: string) {
  return {
    path,
    get: async () => {
      const snapshot = docs.get(path);
      await yieldToOthers();
      return { data: () => snapshot };
    },
    set: async (value: Record<string, unknown>, options?: { merge?: boolean }) => {
      write(path, value, options?.merge);
    },
  };
}

/** Yield to every other pending run, so racing transactions interleave. */
const yieldToOthers = () => new Promise((resolve) => setImmediate(resolve));

/**
 * Optimistic transactions like Firestore's: reads are recorded with their
 * version, writes are buffered, and the commit retries the whole function if
 * any read document changed meanwhile. Each read yields, so twenty runs started
 * together all read before any commits.
 */
async function runTransaction<T>(
  work: (tx: {
    get: (ref: Ref) => Promise<{ data: () => Record<string, unknown> | undefined }>;
    set: (ref: Ref, value: Record<string, unknown>, options?: { merge?: boolean }) => void;
  }) => Promise<T>
): Promise<T> {
  for (let attempt = 0; attempt < 50; attempt++) {
    const reads = new Map<string, number>();
    const writes: Array<() => void> = [];
    const result = await work({
      get: async (ref) => {
        reads.set(ref.path, versions.get(ref.path) ?? 0);
        const snapshot = docs.get(ref.path);
        await yieldToOthers();
        return { data: () => snapshot };
      },
      set: (ref, value, options) => {
        writes.push(() => write(ref.path, value, options?.merge));
      },
    });
    const stale = [...reads].some(([path, v]) => (versions.get(path) ?? 0) !== v);
    if (stale) continue;
    writes.forEach((apply) => apply());
    return result;
  }
  throw new Error("transaction retried too often");
}

jest.mock("firebase-admin", () => ({
  firestore: Object.assign(
    jest.fn(() => ({
      collection: (name: string) => ({ doc: (id: string) => docRef(`${name}/${id}`) }),
      doc: (path: string) => docRef(path),
      runTransaction,
    })),
    {
      Timestamp: {
        now: () => {
          const ms = Date.now();
          return { toMillis: () => ms };
        },
      },
    }
  ),
  auth: () => ({ getUser }),
}));

jest.mock("./notifyAdmins", () => ({
  notifyAdmins: jest.fn(async () => 1),
  notifyAdminsScanDigest: jest.fn(),
  notifyAdminsVisitDigest: jest.fn(),
  isAdminData: (data: Record<string, unknown> | undefined) => data?.role === "admin",
}));

import { notifyAdmins } from "./notifyAdmins";
import {
  pulseCollectionCreated,
  pulseSequenceCreated,
  pulseSoftwareSubmission,
} from "./pulseTriggers";

type Runnable = { run: (event: unknown) => Promise<unknown> };
const notify = notifyAdmins as jest.Mock;

const MEMBER = {
  email: "member@example.com",
  displayName: "Member",
  providerData: [{ providerId: "password" }],
};
const GUEST = { email: undefined, displayName: undefined, providerData: [] };

function sequenceEvent(userId: string, sequenceId: string) {
  return {
    params: { userId, sequenceId },
    data: { data: () => ({ word: "ABBA" }) },
  };
}

function collectionEvent(userId: string, collectionId: string) {
  return {
    params: { userId, collectionId },
    data: { data: () => ({ name: "Warmups" }) },
  };
}

function submissionEvent(submissionId: string, url: string) {
  return {
    params: { submissionId },
    data: { data: () => ({ name: "Some Tool", url }) },
  };
}

beforeEach(() => {
  docs.clear();
  versions.clear();
  notify.mockClear();
  getUser.mockReset();
});

describe("new content pushes", () => {
  it("still pages for a guest's save, named honestly", async () => {
    docs.set("users/guest-1", { sequenceCount: 1 });
    getUser.mockResolvedValue(GUEST);

    await (pulseSequenceCreated as unknown as Runnable).run(sequenceEvent("guest-1", "s1"));

    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify.mock.calls[0][0].message).toBe('A guest saved "ABBA"');
  });

  it("lets one guest content ping through per shared window, across guests", async () => {
    getUser.mockResolvedValue(GUEST);
    const seq = pulseSequenceCreated as unknown as Runnable;
    const start = 1_000_000_000_000;
    const now = jest.spyOn(Date, "now").mockReturnValue(start);
    try {
      for (let i = 0; i < 5; i++) {
        docs.set(`users/guest-${i}`, {});
        await seq.run(sequenceEvent(`guest-${i}`, "s1"));
      }
      expect(notify).toHaveBeenCalledTimes(1);

      now.mockReturnValue(start + 5 * 60 * 1000 + 1);
      docs.set("users/guest-late", {});
      await seq.run(sequenceEvent("guest-late", "s1"));
      expect(notify).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it("keeps the content throttle apart from the 'is back' throttle", async () => {
    docs.set("users/member-9", { displayName: "Member" });
    getUser.mockResolvedValue(MEMBER);

    await (pulseSequenceCreated as unknown as Runnable).run(sequenceEvent("member-9", "s1"));

    const state = docs.get("pulseState/member-9") ?? {};
    expect(Object.keys(state)).toEqual(["lastContentNotifiedAt"]);
  });

  it("caps a long name or title in the push text", async () => {
    docs.set("users/member-10", { displayName: "N".repeat(500) });
    getUser.mockResolvedValue(MEMBER);

    await (pulseCollectionCreated as unknown as Runnable).run({
      params: { userId: "member-10", collectionId: "c1" },
      data: { data: () => ({ name: "T".repeat(500) }) },
    });

    const { message } = notify.mock.calls[0][0];
    expect(message.length).toBeLessThan(200);
    expect(message).toContain("…");
  });

  it("pages once per owner per window, across sequences and collections", async () => {
    docs.set("users/member-1", { displayName: "Member" });
    docs.set("users/member-2", { displayName: "Other" });
    getUser.mockResolvedValue(MEMBER);

    const seq = pulseSequenceCreated as unknown as Runnable;
    const col = pulseCollectionCreated as unknown as Runnable;
    await seq.run(sequenceEvent("member-1", "s1"));
    await seq.run(sequenceEvent("member-1", "s2"));
    await col.run(collectionEvent("member-1", "c1"));
    await seq.run(sequenceEvent("member-2", "s1"));

    expect(notify).toHaveBeenCalledTimes(2);
    expect(notify.mock.calls.map(([n]) => n.fromUserId)).toEqual(["member-1", "member-2"]);
  });

  it("pages the same owner again once the window has passed", async () => {
    docs.set("users/member-3", { displayName: "Member" });
    getUser.mockResolvedValue(MEMBER);
    const seq = pulseSequenceCreated as unknown as Runnable;

    const start = 1_000_000_000_000;
    const now = jest.spyOn(Date, "now").mockReturnValue(start);
    try {
      await seq.run(sequenceEvent("member-3", "s1"));
      now.mockReturnValue(start + 30 * 60 * 1000 - 1);
      await seq.run(sequenceEvent("member-3", "s2"));
      now.mockReturnValue(start + 30 * 60 * 1000 + 1);
      await seq.run(sequenceEvent("member-3", "s3"));
    } finally {
      now.mockRestore();
    }

    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("lets exactly one of twenty saves started at once page an admin", async () => {
    docs.set("users/member-race", { displayName: "Racer" });
    getUser.mockResolvedValue(MEMBER);
    const seq = pulseSequenceCreated as unknown as Runnable;

    await Promise.all(
      Array.from({ length: 20 }, (_, i) => seq.run(sequenceEvent("member-race", `s${i}`)))
    );

    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("lets exactly one of twenty guests' saves started at once through the shared window", async () => {
    getUser.mockResolvedValue(GUEST);
    const seq = pulseSequenceCreated as unknown as Runnable;
    for (let i = 0; i < 20; i++) docs.set(`users/racer-${i}`, {});

    await Promise.all(
      Array.from({ length: 20 }, (_, i) => seq.run(sequenceEvent(`racer-${i}`, "s1")))
    );

    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("does not use up a guest's own slot when the shared window refuses them", async () => {
    getUser.mockResolvedValue(GUEST);
    const seq = pulseSequenceCreated as unknown as Runnable;
    const start = 1_000_000_000_000;
    const now = jest.spyOn(Date, "now").mockReturnValue(start);
    try {
      docs.set("users/guest-a", {});
      docs.set("users/guest-b", {});
      await seq.run(sequenceEvent("guest-a", "s1")); // takes the shared window
      await seq.run(sequenceEvent("guest-b", "s1")); // refused by the shared window
      expect(docs.get("pulseState/guest-b")).toBeUndefined();

      now.mockReturnValue(start + 5 * 60 * 1000 + 1);
      await seq.run(sequenceEvent("guest-b", "s2")); // shared window free again
      expect(notify).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });

  it("uses a 30-minute window for an owner's content", async () => {
    docs.set("users/member-30", { displayName: "Member" });
    getUser.mockResolvedValue(MEMBER);
    const seq = pulseSequenceCreated as unknown as Runnable;
    const start = 1_000_000_000_000;
    const now = jest.spyOn(Date, "now").mockReturnValue(start);
    try {
      await seq.run(sequenceEvent("member-30", "s1"));
      now.mockReturnValue(start + 31 * 60 * 1000);
      await seq.run(sequenceEvent("member-30", "s2"));
    } finally {
      now.mockRestore();
    }
    expect(notify).toHaveBeenCalledTimes(2);
  });

  it("never pages for an admin's own content", async () => {
    docs.set("users/admin-1", { role: "admin" });
    getUser.mockResolvedValue(MEMBER);

    await (pulseSequenceCreated as unknown as Runnable).run(sequenceEvent("admin-1", "s1"));

    expect(notify).not.toHaveBeenCalled();
  });
});

describe("software list submission push", () => {
  it("leaves the submitted link out of the message and the data", async () => {
    const link = "https://example.invalid/phish";
    await (pulseSoftwareSubmission as unknown as Runnable).run(submissionEvent("sub-1", link));

    expect(notify).toHaveBeenCalledTimes(1);
    const [payload] = notify.mock.calls[0];
    expect(payload.message).toBe('Software list submission: "Some Tool"');
    expect(JSON.stringify(payload)).not.toContain("example.invalid");
    expect(payload.data).toEqual({ submissionId: "sub-1", toolName: "Some Tool" });
  });

  it("lets exactly one of twenty submissions posted at once page an admin", async () => {
    const run = (pulseSoftwareSubmission as unknown as Runnable).run;
    await Promise.all(Array.from({ length: 20 }, (_, i) => run(submissionEvent(`burst-${i}`, ""))));
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("pages once per window for all submissions together", async () => {
    const run = (pulseSoftwareSubmission as unknown as Runnable).run;
    const start = 1_000_000_000_000;
    const now = jest.spyOn(Date, "now").mockReturnValue(start);
    try {
      await run(submissionEvent("sub-1", ""));
      await run(submissionEvent("sub-2", ""));
      await run(submissionEvent("sub-3", ""));
      expect(notify).toHaveBeenCalledTimes(1);

      now.mockReturnValue(start + 30 * 60 * 1000 + 1);
      await run(submissionEvent("sub-4", ""));
      expect(notify).toHaveBeenCalledTimes(2);
    } finally {
      now.mockRestore();
    }
  });
});
