import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// On a touch screen, phone or tablet, Fuse's settings for new paths open
// folded: one summary row per group, opened one at a time, never every choice
// at once. A tall phone or a tablet's sheet could fit the whole form, which is
// exactly the wall this keeps away. A computer's column keeps the whole form.
describe("Fuse new-path settings on a touch screen", () => {
  const panel = readFileSync(
    resolve(
      process.cwd(),
      "src/lib/features/fuse/components/FuseRecipeSettings.svelte"
    ),
    "utf8"
  );

  it("folds on any touch screen, not only a phone", () => {
    expect(panel).toMatch(/new MediaQuery\("\(pointer: coarse\)"\)/);
    expect(panel).toMatch(
      /const folded = \$derived\(phone \|\| touchQuery\.current\)/
    );
  });

  it("never lays the whole form out, or its tabs, when folded", () => {
    expect(panel).toMatch(
      /const wholeForm = \$derived\(\s*folded\s*\?\s*null\s*:\s*resolveFuseRecipeForm\(/
    );
    expect(panel).toMatch(
      /const tabs = \$derived\(\s*wholeForm \|\| folded\s*\?\s*null/
    );
    expect(panel).toContain("<SettingsDrillPanel");
    expect(panel).toContain("facts={facts[group]}");
  });
});
