import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// On a tablet the Customize dock's own row (page tabs, Done, Tune's back and
// off buttons) fell back to the phone's 36px. The layout law asks 44px of a
// tablet. The raise stays on that row: the effects panel's tile fit counts its
// own action row as 36px, and raising that row pushed it out of the dock.
describe("Fuse Customize dock on a tablet", () => {
  it("raises only the dock's own row to the tablet tap size", () => {
    const dock = readFileSync(
      resolve(
        process.cwd(),
        "src/lib/features/fuse/components/FuseCustomizeDock.svelte"
      ),
      "utf8"
    );

    expect(dock).toMatch(
      /@media \(pointer: coarse\) and \(min-width: 600px\) and \(min-height: 600px\) \{\s*\.dock-head \{\s*--alt-touch-target: 46px;/
    );
  });
});
