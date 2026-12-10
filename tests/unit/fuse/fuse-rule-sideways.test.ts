import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// A phone held sideways shows the Rule sheet in columns. Quarter adds a turn
// row; stacked under the lead and the options it made the sheet scroll and cut
// the row in half (German, 915 x 412). While it shows, it gets its own column.
describe("Fuse Rule sheet on a phone held sideways", () => {
  it("gives Quarter's turn row a column of its own, its two turns stacked", () => {
    const picker = readFileSync(
      resolve(
        process.cwd(),
        "src/lib/features/fuse/components/FuseTransformPicker.svelte"
      ),
      "utf8"
    );
    const sideways = picker.slice(
      picker.indexOf("@media (max-height: 480px) and (min-width: 600px)"),
      picker.indexOf("@media (max-height: 400px) and (min-width: 600px)")
    );

    expect(sideways).toContain(
      ".transform-picker:has(.offset-axis) {"
    );
    expect(sideways).toMatch(/"lead tiles offset"\s*"options tiles offset"/);
    expect(sideways).toMatch(
      /:has\(\.offset-axis\)\s*\.offset-axis\s*:global\(\.ui-segments\)\s*\{\s*flex-direction: column;/
    );
  });
});
