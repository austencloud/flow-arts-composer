import { beforeEach, describe, expect, it, vi } from "vitest";

// Each chunk lands when its test says so; a chunk set to fail rejects.
const gates = vi.hoisted(() => {
  const make = () => {
    let open = (): void => {};
    const ready = new Promise<void>((resolve) => {
      open = resolve;
    });
    return { ready, open };
  };
  const current = {} as Record<string, ReturnType<typeof make>>;
  const chunk = (key: string) => async () => {
    await current[key]!.ready;
    return { default: () => {} };
  };
  return { make, current, chunk };
});

vi.mock("./StandardWorkspaceLayout.svelte", gates.chunk("layout"));
vi.mock("./CreationWorkspaceArea.svelte", gates.chunk("area"));
vi.mock(
  "../../generate/components/GeneratePanel.svelte",
  gates.chunk("generate")
);

type Loaders = typeof import("./create-method-loaders");
let loaders: Loaders;

beforeEach(async () => {
  vi.resetModules();
  for (const key of ["layout", "area", "generate"]) {
    gates.current[key] = gates.make();
  }
  loaders = await import("./create-method-loaders");
});

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("warmCreateEntry", () => {
  it("is warm only once the layout, the area and the panel are all in", async () => {
    const warmed = loaders.warmCreateEntry("generate");
    gates.current.layout!.open();
    gates.current.generate!.open();
    await flush();
    expect(loaders.isCreateEntryWarm("generate")).toBe(false);
    gates.current.area!.open();
    await warmed;
    expect(loaders.isCreateEntryWarm("generate")).toBe(true);
  });

  it("counts the layout the module loads for itself as in", async () => {
    const own = loaders.loadWorkspaceLayout();
    gates.current.layout!.open();
    await own;
    gates.current.area!.open();
    gates.current.generate!.open();
    await Promise.all([
      loaders.warmWorkspaceArea(),
      loaders.warmCreateMethod("generate"),
    ]);
    expect(loaders.isCreateEntryWarm("generate")).toBe(true);
  });

  it("settles when a chunk fails, so a waiting tap still goes", async () => {
    const panels = loaders.CREATE_METHOD_PANEL_LOADERS as Record<
      string,
      () => Promise<unknown>
    >;
    panels.generate = () => Promise.reject(new Error("offline"));
    const warmed = loaders.warmCreateEntry("generate");
    gates.current.layout!.open();
    gates.current.area!.open();
    await expect(warmed).resolves.toBeUndefined();
    expect(loaders.isCreateEntryWarm("generate")).toBe(false);
  });
});
