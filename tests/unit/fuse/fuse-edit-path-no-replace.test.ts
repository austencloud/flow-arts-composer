import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Edit path changes the path on screen. Picking a different path altogether
// (a saved LOOP, a shape, one built step by step) is the path menu's job; the
// edit screen used to repeat those three as a row of its own.
const read = (file: string): string =>
  readFileSync(resolve(process.cwd(), file), "utf8");

describe("Fuse Edit path", () => {
  it("holds only the path and the tools that change it", () => {
    const screen = read(
      "src/lib/features/fuse/components/FuseEditPathScreen.svelte"
    );
    expect(screen).not.toContain("replace-panel");
    expect(screen).not.toContain("FuseSoloLoopPicker");
    expect(screen).not.toContain("FuseVtgPathPicker");
    expect(screen).toContain("<SequenceTransformActions");
  });

  it("leaves picking another path in the path's menu", () => {
    const card = read("src/lib/features/fuse/components/FuseSourceCard.svelte");
    for (const key of [
      "fuse_card_menu_choose_saved",
      "fuse_card_menu_choose_shape",
      "fuse_card_menu_build_custom",
    ]) {
      expect(card).toContain(`t("${key}")`);
    }
  });
});
