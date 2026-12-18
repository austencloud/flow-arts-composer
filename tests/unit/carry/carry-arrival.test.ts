// @vitest-environment jsdom
/**
 * A carry arriving in a normal browser keeps the guest's work on this device
 * and nothing else: never doubled, never over an existing row, never past the
 * guest cap, never over unsaved Create work, never to the cloud.
 */
import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { SequenceData } from "#lib/shared/foundation/domain/models/sequence-data.js";

/** Generous under a full parallel run, where a second can pass before a timer fires. */
const SETTLE = { timeout: 10_000 };
const authStateMock = {
  isAuthenticated: true,
  isAnonymous: true,
  isFullAccount: false,
  effectiveUserId: "guest-1" as string | null,
};
const showToastMock = vi.fn();
const saveSequenceMock = vi.fn().mockResolvedValue({});
const getLibrarySaveServiceMock = vi.fn(() => ({
  saveSequence: saveSequenceMock,
}));
const setCurrentModuleMock = vi.fn();
const setActiveTabMock = vi.fn();
const handleModuleChangeMock = vi.fn(async () => {});
/** Where the person landed, as navigation state reports it. */
const nav = {
  currentModule: "create",
  activeTab: "construct",
  isCreateFrontDoorOpen: false,
  browseHome: false,
};

vi.mock("#lib/shared/auth/state/auth-state.svelte.js", () => ({
  authState: authStateMock,
  awaitAuthSettled: async () => {},
}));
vi.mock("#lib/shared/auth/services/guest-identity.js", () => ({
  ensureGuestIdentity: vi.fn(async () => {}),
}));
vi.mock("#lib/shared/toast/state/toast-state.svelte.js", () => ({
  showToast: (...args: unknown[]) => showToastMock(...args),
}));
vi.mock("#lib/shared/i18n/i18n.svelte.js", () => ({
  t: (key: string, params?: Record<string, unknown>) =>
    params ? `${key} ${JSON.stringify(params)}` : key,
}));
vi.mock("#lib/features/library/get-library-save-service.js", () => ({
  getLibrarySaveService: () => getLibrarySaveServiceMock(),
}));
vi.mock("#lib/shared/navigation/services/sequence-hydrator.js", () => ({
  hydrateSequence: async (sequence: SequenceData) => ({
    ...sequence,
    word: sequence.steps.map((s) => s.letter ?? "").join(""),
  }),
}));
vi.mock("#lib/shared/navigation/state/navigation-state.svelte.js", () => ({
  navigationState: {
    setCurrentModule: (...a: unknown[]) => setCurrentModuleMock(...a),
    setActiveTab: (...a: unknown[]) => setActiveTabMock(...a),
    get currentModule() {
      return nav.currentModule;
    },
    get activeTab() {
      return nav.activeTab;
    },
    get isCreateFrontDoorOpen() {
      return nav.currentModule === "create" && nav.isCreateFrontDoorOpen;
    },
    isModuleHomeOpen: (id: string) =>
      id === "browse" && nav.currentModule === "browse" && nav.browseHome,
  },
}));

vi.mock(
  "#lib/shared/navigation-coordinator/navigation-coordinator.svelte.js",
  () => ({
    handleModuleChange: (...a: unknown[]) => handleModuleChangeMock(...a),
  })
);

const { db } = await import("#lib/shared/persistence/database/tka-database.js");
const { commitDraft, getDraftHead } =
  await import("#lib/features/create/shared/services/draft-storage.js");
const { getSavedSequenceIds, recordSavedSequenceId } =
  await import("#lib/shared/library/services/saved-sequence-ledger.js");
const { computeHash } =
  await import("#lib/shared/library/services/sequence-content-hasher.js");
const { buildCarryValue, readCarryValue, CARRY_FRESH_MS } =
  await import("#lib/shared/carry/carry-codec.js");
const { receiveCarry, planLanding } =
  await import("#lib/features/carry/carry-receiver.js");
const { corpusSequence } = await import("./carry-fixtures");

const PENDING_EDIT_KEY = "tka-pending-edit-sequence";
const NOW = 1_800_000_000_000;

function sample(index: number): SequenceData {
  return corpusSequence(8, index);
}

async function carryOf(
  items: { sequence: SequenceData; open?: boolean; saved?: boolean }[],
  stampedAt = NOW
): Promise<string> {
  const built = await buildCarryValue(items, {
    now: stampedAt,
    app: "Facebook",
  });
  expect(built.leftBehind).toBe(0);
  return built.value!;
}

/** The sequence as it reads back from the carry. */
function carried(value: string, index: number): SequenceData {
  return readCarryValue(value)!.items[index]!.sequence;
}

async function putOwnRow(id: string, sequence: SequenceData, uid = "guest-1") {
  await db.sequences.put({
    ...sequence,
    id,
    name: `kept ${id}`,
    syncStatus: "synced",
  } as SequenceData);
  recordSavedSequenceId(uid, id);
}

async function rowsOf(uid = "guest-1"): Promise<SequenceData[]> {
  const ids = getSavedSequenceIds(uid);
  return (await db.sequences.bulkGet(ids)).filter(
    (r): r is SequenceData => !!r
  );
}

async function putDraft(sequence: SequenceData | null) {
  const work = sequence ?? { ...sample(0), steps: [] };
  await commitDraft("construct", null, {
    id: `v-${Math.random()}`,
    sessionId: "s1",
    mode: "construct",
    savedAt: NOW - 5000,
    workspace: {
      currentSequence: { ...work, id: "draft", name: "draft" },
      selectedStartPlacement: null,
      hasStartPlacement: false,
      activeBuildSection: "construct",
    },
  } as never);
}

function landIn(
  currentModule: string,
  activeTab: string,
  frontDoor = false
): void {
  nav.currentModule = currentModule;
  nav.activeTab = activeTab;
  nav.isCreateFrontDoorOpen = frontDoor;
  nav.browseHome = false;
}

beforeEach(async () => {
  vi.clearAllMocks();
  landIn("create", "construct");
  localStorage.clear();
  await db.sequences.clear();
  await db.userWork.clear();
  authStateMock.isAnonymous = true;
  authStateMock.isFullAccount = false;
  authStateMock.effectiveUserId = "guest-1";
});

describe("carry arrival: a guest, fresh", () => {
  it("keeps the saves on this device and opens the open one in Create", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch");
    const value = await carryOf([
      { sequence: sample(0), open: true },
      { sequence: sample(1) },
      { sequence: sample(2) },
    ]);
    const outcome = await receiveCarry(value, NOW + 60_000);

    expect(outcome).toMatchObject({
      arrived: 3,
      count: 3,
      saved: 2,
      opened: true,
    });
    const rows = await rowsOf();
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.syncStatus).toBe("local");
      expect(row.thumbnails).toEqual([]);
    }
    const pending = JSON.parse(localStorage.getItem(PENDING_EDIT_KEY)!);
    expect(await computeHash(pending)).toBe(
      await computeHash(carried(value, 0))
    );
    expect(showToastMock).toHaveBeenCalledTimes(1);
    expect(showToastMock.mock.calls[0]![0]).toMatchObject({
      message: 'carry_arrived_many_from_app {"app":"Facebook","count":3}',
      duration: 8000,
      action: { label: "tab_browse_saved" },
    });
    // Nothing went to the cloud, the save service or the network.
    expect(getLibrarySaveServiceMock).not.toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("a second arrival right after the first (handoff still waiting) adds nothing and says nothing", async () => {
    const value = await carryOf([
      { sequence: sample(0), open: true },
      { sequence: sample(1) },
    ]);
    await receiveCarry(value, NOW);
    const before = await db.sequences.toArray();
    const pending = localStorage.getItem(PENDING_EDIT_KEY);
    showToastMock.mockClear();

    const outcome = await receiveCarry(value, NOW + 1000);
    expect(outcome?.saved).toBe(0);
    expect(await db.sequences.toArray()).toEqual(before);
    expect(localStorage.getItem(PENDING_EDIT_KEY)).toBe(pending);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it("a second arrival once Create's draft holds it adds nothing", async () => {
    const value = await carryOf([{ sequence: sample(0), open: true }]);
    expect((await receiveCarry(value, NOW))?.opened).toBe(true);
    // Create took the handoff and autosaved it as its draft.
    localStorage.removeItem(PENDING_EDIT_KEY);
    await putDraft(carried(value, 0));
    showToastMock.mockClear();

    const again = await receiveCarry(value, NOW + 1000);
    expect(again).toMatchObject({ opened: false, saved: 0, count: 0 });
    expect(localStorage.getItem(PENDING_EDIT_KEY)).toBeNull();
    expect(await db.sequences.count()).toBe(0);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it("opened, then replaced in Create by other work, then sent again: it is kept", async () => {
    const value = await carryOf([{ sequence: sample(0), open: true }]);
    expect((await receiveCarry(value, NOW))?.opened).toBe(true);
    localStorage.removeItem(PENDING_EDIT_KEY);
    await putDraft(sample(9));
    const draftBefore = JSON.stringify(await getDraftHead("construct"));

    const again = await receiveCarry(value, NOW + 1000);
    expect(again).toMatchObject({ opened: false, saved: 1, arrived: 1 });
    const rows = await rowsOf();
    expect(rows).toHaveLength(1);
    expect(await computeHash(rows[0]!)).toBe(
      await computeHash(carried(value, 0))
    );
    expect(JSON.stringify(await getDraftHead("construct"))).toBe(draftBefore);
  });

  it("an open one that is a save is kept AND opened in an empty Create, counted once", async () => {
    const value = await carryOf([
      { sequence: sample(0), open: true, saved: true },
    ]);
    const outcome = await receiveCarry(value, NOW);
    expect(outcome).toMatchObject({
      arrived: 1,
      count: 1,
      saved: 1,
      opened: true,
      openedSaved: true,
    });
    const rows = await rowsOf();
    expect(rows).toHaveLength(1);
    const pending = JSON.parse(localStorage.getItem(PENDING_EDIT_KEY)!);
    expect(await computeHash(pending)).toBe(await computeHash(rows[0]!));
    // Everything that came is on screen: no Saved work button.
    const toast = showToastMock.mock.calls[0]![0];
    expect(toast.message).toBe('carry_arrived_one_from_app {"app":"Facebook"}');
    expect(toast.action).toBeUndefined();

    // Arriving again adds nothing.
    showToastMock.mockClear();
    expect((await receiveCarry(value, NOW + 1000))?.count).toBe(0);
    expect(await rowsOf()).toHaveLength(1);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it("a cleared Create head counts as not empty: the open one is a save", async () => {
    await putDraft(null);
    expect(await getDraftHead("construct")).not.toBeNull();
    const value = await carryOf([{ sequence: sample(0), open: true }]);
    const outcome = await receiveCarry(value, NOW);
    expect(outcome).toMatchObject({ opened: false, saved: 1 });
    expect(localStorage.getItem(PENDING_EDIT_KEY)).toBeNull();
    expect(showToastMock.mock.calls[0]![0].action.label).toBe(
      "tab_browse_saved"
    );
  });

  it("leaves an existing row byte for byte and never doubles it", async () => {
    const value = await carryOf([{ sequence: sample(1) }]);
    await putOwnRow("mine", carried(value, 0));
    const before = JSON.stringify(await db.sequences.get("mine"));

    const outcome = await receiveCarry(value, NOW);
    expect(outcome?.saved).toBe(0);
    expect(JSON.stringify(await db.sequences.get("mine"))).toBe(before);
    expect(await db.sequences.count()).toBe(1);
    expect(showToastMock).not.toHaveBeenCalled();
  });

  it("someone else's row with the same content does not count as here", async () => {
    const value = await carryOf([{ sequence: sample(1) }]);
    await putOwnRow("theirs", carried(value, 0), "someone-else");

    const outcome = await receiveCarry(value, NOW);
    expect(outcome?.saved).toBe(1);
    expect((await rowsOf())[0]!.id).not.toBe("theirs");
  });

  it("fills free places newest first and names the rest (0, 2 and 3 present)", async () => {
    const value = await carryOf([
      { sequence: sample(3) },
      { sequence: sample(4) },
      { sequence: sample(5) },
    ]);

    // None present: all three fit.
    expect(await receiveCarry(value, NOW)).toMatchObject({
      saved: 3,
      count: 3,
    });

    // Two present: one place left, the newest takes it.
    localStorage.clear();
    await db.sequences.clear();
    showToastMock.mockClear();
    await putOwnRow("a", sample(6));
    await putOwnRow("b", sample(7));
    const two = await receiveCarry(value, NOW);
    expect(two).toMatchObject({ saved: 1, arrived: 1, count: 3 });
    const kept = (await rowsOf()).find((r) => r.id !== "a" && r.id !== "b")!;
    expect(await computeHash(kept)).toBe(await computeHash(carried(value, 0)));
    expect(showToastMock.mock.calls[0]![0].message).toBe(
      'carry_arrived_partial_one {"saved":1,"count":3}'
    );

    // Three present: no place left.
    localStorage.clear();
    await db.sequences.clear();
    showToastMock.mockClear();
    await putOwnRow("a", sample(6));
    await putOwnRow("b", sample(7));
    await putOwnRow("c", sample(8));
    const three = await receiveCarry(value, NOW);
    expect(three).toMatchObject({ saved: 0, arrived: 0, count: 3 });
    expect(getSavedSequenceIds("guest-1")).toHaveLength(3);
    expect(showToastMock.mock.calls[0]![0].message).toBe(
      'carry_arrived_no_room_many {"count":3}'
    );
  });

  it("one sequence and no room says so", async () => {
    await putOwnRow("a", sample(6));
    await putOwnRow("b", sample(7));
    await putOwnRow("c", sample(8));
    const value = await carryOf([{ sequence: sample(1) }]);
    await receiveCarry(value, NOW);
    expect(showToastMock.mock.calls[0]![0].message).toBe(
      "carry_arrived_no_room"
    );
  });

  it("never touches unsaved Create work: the open one becomes a save", async () => {
    const work = { ...sample(9), id: "draft", name: "draft" };
    await commitDraft("construct", null, {
      id: "v1",
      sessionId: "s1",
      mode: "construct",
      savedAt: NOW - 5000,
      workspace: {
        currentSequence: work,
        selectedStartPlacement: null,
        hasStartPlacement: false,
        activeBuildSection: "construct",
      },
    } as never);
    const before = JSON.stringify(await getDraftHead("construct"));

    const value = await carryOf([{ sequence: sample(0), open: true }]);
    const outcome = await receiveCarry(value, NOW);

    expect(outcome).toMatchObject({ saved: 1, opened: false });
    expect(localStorage.getItem(PENDING_EDIT_KEY)).toBeNull();
    expect(JSON.stringify(await getDraftHead("construct"))).toBe(before);
  });
});

describe("carry arrival: where the person landed", () => {
  const guest = (handed: boolean, handedSaved: boolean, saved: number) => ({
    handed,
    handedSaved,
    saved,
    fullAccount: false,
  });

  it("Construct: the handed one is on screen; only off-screen saves get a button", () => {
    expect(planLanding("construct", guest(true, true, 1))).toEqual({
      move: false,
      onScreen: true,
      button: null,
    });
    expect(planLanding("construct", guest(true, false, 3)).button).toBe(
      "saved"
    );
    expect(planLanding("construct", guest(true, false, 0)).button).toBeNull();
  });

  it("Create's first screen with an open one: into Construct", () => {
    expect(planLanding("create-door", guest(true, false, 0))).toEqual({
      move: true,
      onScreen: true,
      button: null,
    });
    expect(planLanding("create-door", guest(true, false, 2)).button).toBe(
      "saved"
    );
  });

  it("Create's first screen with only saves: stays, with Saved work", () => {
    expect(planLanding("create-door", guest(false, false, 3))).toEqual({
      move: false,
      onScreen: false,
      button: "saved",
    });
  });

  it("saved work page: never moved, no button for saves; Open for an unsaved open one", () => {
    expect(planLanding("saved-work", guest(true, true, 1))).toEqual({
      move: false,
      onScreen: false,
      button: null,
    });
    expect(planLanding("saved-work", guest(false, false, 3)).button).toBeNull();
    expect(planLanding("saved-work", guest(true, false, 0)).button).toBe(
      "open"
    );
    expect(planLanding("saved-work", guest(true, false, 2)).button).toBe(
      "open"
    );
  });

  it("anywhere else: never moved; Saved work for saves, Open for only an unsaved open one", () => {
    expect(planLanding("elsewhere", guest(true, true, 1))).toEqual({
      move: false,
      onScreen: false,
      button: "saved",
    });
    expect(planLanding("elsewhere", guest(true, false, 0)).button).toBe("open");
    expect(planLanding("elsewhere", guest(true, false, 2)).button).toBe(
      "saved"
    );
  });

  it("a full account: the same moves, the button stays Save", () => {
    const full = {
      handed: true,
      handedSaved: false,
      saved: 0,
      fullAccount: true,
    };
    expect(planLanding("create-door", full)).toMatchObject({
      move: true,
      button: "save",
    });
    expect(planLanding("elsewhere", full)).toMatchObject({
      move: false,
      button: "save",
    });
  });

  it("landed on Create's first screen: goes into Construct with the line", async () => {
    landIn("create", "", true);
    const value = await carryOf([{ sequence: sample(0), open: true }]);
    await receiveCarry(value, NOW);
    await vi.waitFor(
      () =>
        expect(handleModuleChangeMock).toHaveBeenCalledWith(
          "create",
          "construct"
        ),
      SETTLE
    );
    expect(showToastMock.mock.calls[0]![0].action).toBeUndefined();
  });

  it("landed in the Guide with an unsaved open one: stays, the line says Open", async () => {
    landIn("learn", "guide");
    const value = await carryOf([{ sequence: sample(0), open: true }]);
    await receiveCarry(value, NOW);
    const toast = showToastMock.mock.calls[0]![0];
    expect(toast.action.label).toBe("viewer_ui_open");
    expect(handleModuleChangeMock).not.toHaveBeenCalled();
    toast.action.onClick();
    await vi.waitFor(
      () =>
        expect(handleModuleChangeMock).toHaveBeenCalledWith(
          "create",
          "construct"
        ),
      SETTLE
    );
  });

  it("landed on the saved work page with one save: no button, never moved", async () => {
    landIn("browse", "saved");
    const value = await carryOf([
      { sequence: sample(0), open: true, saved: true },
    ]);
    const outcome = await receiveCarry(value, NOW);
    expect(outcome).toMatchObject({ saved: 1, opened: true });
    expect(showToastMock.mock.calls[0]![0].action).toBeUndefined();
    expect(handleModuleChangeMock).not.toHaveBeenCalled();
  });

  it("a full account on Create's first screen goes into Construct; the line keeps Save", async () => {
    authStateMock.isAnonymous = false;
    authStateMock.isFullAccount = true;
    authStateMock.effectiveUserId = "account-1";
    landIn("create", "", true);
    const value = await carryOf([{ sequence: sample(0), open: true }]);
    await receiveCarry(value, NOW);
    await vi.waitFor(
      () =>
        expect(handleModuleChangeMock).toHaveBeenCalledWith(
          "create",
          "construct"
        ),
      SETTLE
    );
    expect(showToastMock.mock.calls[0]![0].action.label).toBe("action_save");
  });
});

describe("carry arrival: older than 15 minutes", () => {
  it("saves nothing and only opens the newest, like a shared link", async () => {
    const value = await carryOf(
      [{ sequence: sample(1) }, { sequence: sample(2) }],
      NOW - CARRY_FRESH_MS - 1
    );
    expect(await receiveCarry(value, NOW)).toBeNull();
    expect(await db.sequences.count()).toBe(0);
    expect(showToastMock).not.toHaveBeenCalled();
    const pending = JSON.parse(localStorage.getItem(PENDING_EDIT_KEY)!);
    expect(await computeHash(pending)).toBe(
      await computeHash(carried(value, 0))
    );
    expect(setCurrentModuleMock).toHaveBeenCalledWith("create");
  });
});

describe("carry arrival: a full account", () => {
  beforeEach(() => {
    authStateMock.isAnonymous = false;
    authStateMock.isFullAccount = true;
    authStateMock.effectiveUserId = "account-1";
  });

  it("saves nothing until Save is pressed, then runs the normal save for each", async () => {
    const value = await carryOf([
      { sequence: sample(0), open: true },
      { sequence: sample(1) },
    ]);
    const outcome = await receiveCarry(value, NOW);
    expect(outcome).toMatchObject({ saved: 0, opened: true });
    expect(await db.sequences.count()).toBe(0);
    expect(saveSequenceMock).not.toHaveBeenCalled();

    const toast = showToastMock.mock.calls[0]![0];
    expect(toast.action.label).toBe("action_save");
    // The line stays until Save or the close button.
    expect(toast.duration).toBe(0);
    toast.action.onClick();
    toast.action.onClick();
    await vi.waitFor(
      () => expect(showToastMock).toHaveBeenCalledTimes(2),
      SETTLE
    );
    expect(saveSequenceMock).toHaveBeenCalledTimes(2);
    expect(saveSequenceMock.mock.calls[0]![1]).toMatchObject({
      visibility: "private",
    });
    expect(showToastMock.mock.calls[1]![0].message).toBe(
      "create_save_saved_to_your_library"
    );
  });

  it("a failed save is not claimed: the line comes back with Save for it", async () => {
    saveSequenceMock
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(
        Object.assign(new Error("offline"), { code: "NETWORK" })
      );
    const value = await carryOf([
      { sequence: sample(0) },
      { sequence: sample(1) },
    ]);
    await receiveCarry(value, NOW);
    showToastMock.mock.calls[0]![0].action.onClick();
    await vi.waitFor(
      () => expect(showToastMock).toHaveBeenCalledTimes(2),
      SETTLE
    );
    const again = showToastMock.mock.calls[1]![0];
    expect(again.message).not.toBe("create_save_saved_to_your_library");
    expect(again.duration).toBe(0);

    saveSequenceMock.mockClear();
    again.action.onClick();
    await vi.waitFor(
      () => expect(showToastMock).toHaveBeenCalledTimes(3),
      SETTLE
    );
    expect(saveSequenceMock).toHaveBeenCalledTimes(1);
    expect(
      await computeHash(saveSequenceMock.mock.calls[0]![0] as SequenceData)
    ).toBe(await computeHash(carried(value, 1)));
    expect(showToastMock.mock.calls[2]![0].message).toBe(
      "create_save_saved_to_your_library"
    );
  });

  it("Save after the open one was saved by hand does not double it", async () => {
    const value = await carryOf([
      { sequence: sample(0), open: true },
      { sequence: sample(1) },
    ]);
    await receiveCarry(value, NOW);
    await putOwnRow("by-hand", carried(value, 0), "account-1");
    showToastMock.mock.calls[0]![0].action.onClick();
    await vi.waitFor(
      () => expect(showToastMock).toHaveBeenCalledTimes(2),
      SETTLE
    );
    expect(saveSequenceMock).toHaveBeenCalledTimes(1);
    expect(
      await computeHash(saveSequenceMock.mock.calls[0]![0] as SequenceData)
    ).toBe(await computeHash(carried(value, 1)));
  });

  it("does not open over Create work", async () => {
    localStorage.setItem(PENDING_EDIT_KEY, JSON.stringify(sample(9)));
    const value = await carryOf([{ sequence: sample(0), open: true }]);
    const outcome = await receiveCarry(value, NOW);
    expect(outcome?.opened).toBe(false);
    expect(
      await computeHash(JSON.parse(localStorage.getItem(PENDING_EDIT_KEY)!))
    ).toBe(await computeHash(sample(9)));
  });
});

describe("carry arrival: broken input", () => {
  it("is ignored quietly", async () => {
    expect(await receiveCarry("d1:nonsense")).toBeNull();
    expect(await receiveCarry("")).toBeNull();
    expect(showToastMock).not.toHaveBeenCalled();
    expect(await db.sequences.count()).toBe(0);
  });
});
