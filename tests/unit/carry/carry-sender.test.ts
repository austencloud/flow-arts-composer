// @vitest-environment jsdom
/**
 * The sender writes only inside an in-app browser, only for a guest, and only
 * the guest's own work.
 */
import "fake-indexeddb/auto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";

/** Generous under a full parallel run, where a second can pass before a timer fires. */
const SETTLE = { timeout: 10_000 };
const authStateMock = {
  isAuthenticated: true,
  isAnonymous: true,
  isFullAccount: false,
  effectiveUserId: "guest-1" as string | null,
};
const inAppBrowser = { value: false };
const senderStarted = vi.fn(() => () => {});
const receiveCarryMock = vi.fn(async () => null);

vi.mock("#lib/shared/auth/state/auth-state.svelte.js", () => ({
  authState: authStateMock,
  awaitAuthSettled: async () => {},
}));
vi.mock("#lib/shared/navigation/services/url-state.js", () => ({
  mutateCurrentUrl: vi.fn((mutation: (url: URL) => void) => {
    const url = new URL(window.location.href);
    mutation(url);
    history.replaceState(null, "", url);
  }),
  removeCurrentUrlParams: vi.fn(),
}));
vi.mock("$app/navigation", () => ({
  replaceState: (url: URL) => history.replaceState(null, "", url),
}));
vi.mock("#lib/shared/auth/get-in-app-browser-detector.js", () => ({
  getInAppBrowserDetector: () => ({
    isInAppBrowserOrForced: () => inAppBrowser.value,
    getAppName: () => "Instagram",
  }),
}));
vi.mock("@capacitor/core", () => ({
  Capacitor: { isNativePlatform: () => false },
}));

const { db } = await import("#lib/shared/persistence/database/tka-database.js");
const { commitDraft } =
  await import("#lib/features/create/shared/services/draft-storage.js");
const { recordSavedSequenceId } =
  await import("#lib/shared/library/services/saved-sequence-ledger.js");
const { computeHash } =
  await import("#lib/shared/library/services/sequence-content-hasher.js");
const { buildCarryValue, readCarryValue } =
  await import("#lib/shared/carry/carry-codec.js");
const { collectCarryItems, startCarrySender } =
  await import("#lib/features/carry/carry-sender.js");
const { corpusSequence } = await import("./carry-fixtures");

function sample(index: number): SequenceData {
  return corpusSequence(8, index);
}

async function putRow(
  id: string,
  sequence: SequenceData,
  uid: string,
  at: number
) {
  await db.sequences.put({
    ...sequence,
    id,
    dateAdded: new Date(at),
  } as SequenceData);
  recordSavedSequenceId(uid, id);
}

async function openInCreate(sequence: SequenceData) {
  await commitDraft("construct", null, {
    id: "v1",
    sessionId: "s1",
    mode: "construct",
    savedAt: Date.now(),
    workspace: {
      currentSequence: { ...sequence, id: "draft", name: "draft" },
      selectedStartPlacement: null,
      hasStartPlacement: false,
      activeBuildSection: "construct",
    },
  } as never);
}

const carryInAddress = () =>
  new URL(window.location.href).searchParams.get("carry");

beforeEach(async () => {
  localStorage.clear();
  await db.sequences.clear();
  await db.userWork.clear();
  history.replaceState(null, "", "/create/construct");
  authStateMock.isAnonymous = true;
  authStateMock.isFullAccount = false;
  authStateMock.effectiveUserId = "guest-1";
  inAppBrowser.value = false;
  vi.clearAllMocks();
});

describe("what is carried", () => {
  it("only this guest's own rows, newest first, the open one before them", async () => {
    await putRow("old", sample(1), "guest-1", 1000);
    await putRow("new", sample(2), "guest-1", 2000);
    await putRow("other", sample(3), "someone-else", 3000);
    await openInCreate(sample(4));

    const items = await collectCarryItems("guest-1");
    const hashes = await Promise.all(items.map((i) => computeHash(i.sequence)));
    expect(items.map((i) => !!i.open)).toEqual([true, false, false]);
    expect(hashes).toEqual([
      await computeHash(sample(4)),
      await computeHash(sample(2)),
      await computeHash(sample(1)),
    ]);
    expect(hashes).not.toContain(await computeHash(sample(3)));
  });

  it("an open one that is a save goes first, marked open and saved, once", async () => {
    await putRow("older", sample(2), "guest-1", 1000);
    await putRow("saved", sample(1), "guest-1", 500);
    await putRow("newest", sample(3), "guest-1", 2000);
    await openInCreate(sample(1));
    const items = await collectCarryItems("guest-1");
    expect(items).toHaveLength(3);
    expect(items[0]).toMatchObject({ open: true, saved: true });
    expect(await computeHash(items[0]!.sequence)).toBe(
      await computeHash(sample(1))
    );
    expect(items.slice(1).map((i) => !!i.open)).toEqual([false, false]);

    // And it reads back the same way from the address.
    const built = await buildCarryValue(items, { now: 1 });
    const read = readCarryValue(built.value)!;
    expect(read.items.map((i) => [!!i.open, !!i.saved])).toEqual([
      [true, true],
      [false, false],
      [false, false],
    ]);
  });
});

describe("the sender", () => {
  let stop: (() => void) | null = null;
  afterEach(() => {
    stop?.();
    stop = null;
  });

  it("writes the guest's work into the address, replacing the entry", async () => {
    await putRow("saved", sample(1), "guest-1", 1000);
    const lengthBefore = history.length;
    stop = startCarrySender("Instagram");
    await vi.waitFor(() => expect(carryInAddress()).not.toBeNull(), SETTLE);
    const bundle = readCarryValue(carryInAddress()!, ["Instagram"])!;
    expect(bundle.items).toHaveLength(1);
    expect(bundle.app).toBe("Instagram");
    expect(history.length).toBe(lengthBefore);
  });

  it("writes nothing for a full account, and takes a stale carry away", async () => {
    authStateMock.isAnonymous = false;
    authStateMock.isFullAccount = true;
    authStateMock.effectiveUserId = "account-1";
    await putRow("saved", sample(1), "account-1", 1000);
    history.replaceState(null, "", "/create/construct?carry=d1%3Aold&x=1");
    stop = startCarrySender("Instagram");
    await vi.waitFor(() => expect(carryInAddress()).toBeNull(), SETTLE);
    expect(new URL(window.location.href).searchParams.get("x")).toBe("1");
  });

  it("writes nothing when there is nothing to carry", async () => {
    const { mutateCurrentUrl } =
      await import("#lib/shared/navigation/services/url-state.js");
    stop = startCarrySender(null);
    await new Promise((r) => setTimeout(r, 50));
    expect(mutateCurrentUrl).not.toHaveBeenCalled();
    expect(carryInAddress()).toBeNull();
  });
});

describe("boot", () => {
  beforeEach(() => {
    vi.doMock("#lib/features/carry/carry-sender.js", () => ({
      startCarrySender: senderStarted,
    }));
    vi.doMock("#lib/features/carry/carry-receiver.js", () => ({
      receiveCarry: receiveCarryMock,
    }));
  });
  afterEach(() => {
    vi.doUnmock("#lib/features/carry/carry-sender.js");
    vi.doUnmock("#lib/features/carry/carry-receiver.js");
  });

  it("never starts the sender outside an in-app browser", async () => {
    vi.resetModules();
    const { bootCarry } = await import("#lib/features/carry/carry-boot.js");
    const stopBoot = bootCarry();
    await new Promise((r) => setTimeout(r, 20));
    expect(senderStarted).not.toHaveBeenCalled();
    stopBoot();
  });

  it("starts the sender inside one and never reads a carry there", async () => {
    inAppBrowser.value = true;
    history.replaceState(null, "", "/create/construct?carry=d1%3Ax");
    vi.resetModules();
    const { bootCarry } = await import("#lib/features/carry/carry-boot.js");
    const stopBoot = bootCarry();
    await vi.waitFor(
      () => expect(senderStarted).toHaveBeenCalledWith("Instagram"),
      SETTLE
    );
    expect(receiveCarryMock).not.toHaveBeenCalled();
    stopBoot();
  });

  it("in a normal browser takes the carry out of the address before reading it", async () => {
    history.replaceState(
      null,
      "",
      "/create/construct?carry=d1%3Ax&signin=google"
    );
    receiveCarryMock.mockImplementationOnce(async () => {
      expect(carryInAddress()).toBeNull();
      return null;
    });
    vi.resetModules();
    const { bootCarry } = await import("#lib/features/carry/carry-boot.js");
    const stopBoot = bootCarry();
    expect(carryInAddress()).toBeNull();
    expect(new URL(window.location.href).searchParams.get("signin")).toBe(
      "google"
    );
    await vi.waitFor(
      () => expect(receiveCarryMock).toHaveBeenCalledWith("d1:x"),
      SETTLE
    );
    stopBoot();
  });

  it("does nothing on a demo look", async () => {
    history.replaceState(null, "", "/create/construct?carry=d1%3Ax&demo=1");
    vi.resetModules();
    const { bootCarry } = await import("#lib/features/carry/carry-boot.js");
    bootCarry();
    await new Promise((r) => setTimeout(r, 20));
    expect(receiveCarryMock).not.toHaveBeenCalled();
    expect(carryInAddress()).toBe("d1:x");
  });
});
