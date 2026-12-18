/**
 * A guest's sequence kept on this device only (it came along from an in-app
 * browser, see shared/carry) is marked "local". The background retry never
 * sends it while its owner is a guest; once the same identity is a full
 * account, it syncs like any pending row.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

function makeRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "seq-a",
    name: "A sequence",
    displayName: undefined,
    tags: [] as string[],
    thumbnails: [] as string[],
    steps: [{ letter: "A" }, { letter: "B" }, { letter: "C" }, { letter: "D" }],
    syncStatus: "failed" as const,
    pendingSyncMetadata: { visibility: "private" as const, notes: "" },
    ...overrides,
  };
}

const rows: any[] = [];
const saveSequenceWithMetadataMock = vi.fn().mockResolvedValue({});
/** uid -> ids that uid recorded as its own on this device. */
const ledger = new Map<string, string[]>();
const authStateMock = {
  isAuthenticated: true,
  isAnonymous: false,
  user: { uid: "account-B" },
  effectiveUserId: "account-B" as string | null,
};

// The failure path does `error instanceof FirebaseError`, and the suite-wide
// firebase/app mock does not export it. Only the class identity matters here.
vi.mock("firebase/app", () => ({
  FirebaseError: class FirebaseError extends Error {
    constructor(
      public code: string,
      message: string
    ) {
      super(message);
    }
  },
}));
vi.mock("#lib/shared/persistence/database/tka-database.js", () => ({
  db: {
    sequences: {
      filter: (predicate: (s: unknown) => boolean) => ({
        toArray: async () => rows.filter(predicate),
      }),
      update: vi.fn().mockResolvedValue(1),
    },
  },
}));
vi.mock("#lib/shared/library/get-library-repository.js", () => ({
  getLibraryRepository: () => ({
    saveSequenceWithMetadata: (...a: unknown[]) =>
      saveSequenceWithMetadataMock(...a),
  }),
}));
vi.mock("#lib/shared/library/services/saved-sequence-ledger.js", () => ({
  getSavedSequenceIds: (uid: string | null) => ledger.get(uid ?? "") ?? [],
  getOwnedSequenceIdSet: (uid: string | null) =>
    new Set(ledger.get(uid ?? "") ?? []),
  recordSavedSequenceId: vi.fn(),
  removeSavedSequenceIds: vi.fn(),
  recordUnownedSequenceId: vi.fn(),
  getUnownedSequenceIds: () => [],
  adoptUnownedSequenceIds: () => [],
}));
vi.mock("#lib/shared/auth/state/auth-state.svelte.js", () => ({
  authState: authStateMock,
}));
vi.mock("#lib/shared/offline/state/network-status-state.svelte.js", () => ({
  networkStatusState: { onOnline: vi.fn(() => () => {}) },
}));
vi.mock("#lib/shared/toast/state/toast-state.svelte.js", () => ({
  toast: { info: vi.fn(), warning: vi.fn(), error: vi.fn(), success: vi.fn() },
}));
vi.mock(
  "#lib/shared/library/services/sequence-persistence-coordinator.js",
  () => ({ isSequenceDeletionIntended: () => false })
);

const { retryPendingSyncs } =
  await import("#lib/features/library/services/library-sync-retry.js");

beforeEach(() => {
  vi.clearAllMocks();
  rows.length = 0;
  ledger.clear();
  saveSequenceWithMetadataMock.mockResolvedValue({});
  authStateMock.effectiveUserId = "account-B";
  authStateMock.isAnonymous = false;
});

describe("retryPendingSyncs and a device-only row", () => {
  it("skips a guest's local row", async () => {
    authStateMock.isAnonymous = true;
    authStateMock.effectiveUserId = "guest-1";
    rows.push(makeRow({ id: "carried", syncStatus: "local" }));
    ledger.set("guest-1", ["carried"]);

    await retryPendingSyncs();

    expect(saveSequenceWithMetadataMock).not.toHaveBeenCalled();
  });

  it("still retries a guest's pending row beside it", async () => {
    authStateMock.isAnonymous = true;
    authStateMock.effectiveUserId = "guest-1";
    rows.push(makeRow({ id: "carried", syncStatus: "local" }));
    rows.push(makeRow({ id: "saved", syncStatus: "pending" }));
    ledger.set("guest-1", ["carried", "saved"]);

    await retryPendingSyncs();

    expect(saveSequenceWithMetadataMock).toHaveBeenCalledTimes(1);
    expect(saveSequenceWithMetadataMock.mock.calls[0]![0]).toMatchObject({
      id: "saved",
    });
  });

  it("syncs the row once the same identity is a full account", async () => {
    authStateMock.isAnonymous = false;
    authStateMock.effectiveUserId = "guest-1";
    rows.push(makeRow({ id: "carried", syncStatus: "local" }));
    ledger.set("guest-1", ["carried"]);

    await retryPendingSyncs();

    expect(saveSequenceWithMetadataMock).toHaveBeenCalledTimes(1);
  });
});
