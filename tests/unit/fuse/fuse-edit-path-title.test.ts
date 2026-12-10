import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Edit path's title names the hand being edited. In German, Russian and the
// Romance languages it is longer than a phone's header row, and it used to end
// in "…", which cut off the very word that says which hand.
describe("Fuse Edit path title", () => {
  it("wraps between words instead of ending in an ellipsis", () => {
    const screen = readFileSync(
      resolve(
        process.cwd(),
        "src/lib/features/fuse/components/FuseEditPathScreen.svelte"
      ),
      "utf8"
    );
    const rule = screen.slice(
      screen.indexOf("  .edit-head h2 {"),
      screen.indexOf("}", screen.indexOf("  .edit-head h2 {"))
    );

    expect(rule).not.toContain("text-overflow: ellipsis");
    expect(rule).not.toContain("white-space: nowrap");
    expect(rule).toContain("overflow-wrap: break-word");
  });
});
