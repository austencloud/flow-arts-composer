import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// On an upright tablet a path card's More menu opens upward over the stage.
// The hands' corner pictures sit on a raised layer, and without a stacking
// context of its own the stage's layers outranked the menu, so the stage drew
// over the menu's first item. Nothing else on screen shows this.
describe("Fuse stage layers", () => {
  it("keeps the stage's raised layers inside the stage", () => {
    const preview = readFileSync(
      resolve(
        process.cwd(),
        "src/lib/features/fuse/components/FuseAnimationPreview.svelte"
      ),
      "utf8"
    );

    expect(preview).toMatch(/\.preview-unit \{\s*isolation: isolate;/);
  });
});
