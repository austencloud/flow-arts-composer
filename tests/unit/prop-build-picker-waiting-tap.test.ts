/**
 * A look waiting on its maker can never be chosen, but a tap on it must still
 * answer. On a phone rail the note under the grid is hidden, and a silent tile
 * read as broken: one visitor tapped Lotus Fire seven times in 27 s
 * (2026-12-11, six of them dead clicks).
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const picker = readFileSync(
  resolve("src/lib/shared/3d/components/controls/PropBuildPicker.svelte"),
  "utf8"
);
const en = JSON.parse(readFileSync(resolve("messages/en.json"), "utf8"));

describe("a tap on a waiting look", () => {
  it("still never chooses it", () => {
    expect(picker).toMatch(
      /if \(option\.waitingOnMaker\) \{\s*placeWaitingNote\(tile \?\? null\);\s*showWaitingNote\(option\);\s*return;\s*\}/
    );
  });

  it("says who it waits on, where a phone rail can see it", () => {
    expect(picker).toMatch(/class="waiting-tap-note"\s*role="status"/);
    expect(picker).toContain("placeWaitingNote(tile ?? null);");
    expect(picker).toContain('"prop_build_picker_waiting_on_maker"');
    expect(en.prop_build_picker_waiting_on_maker).toContain("{name}");
  });

  it("links to the maker only when the maker has a page", () => {
    expect(picker).toMatch(
      /\{#if tappedWaiting\.designCredit\?\.sourceUrl\}\s*<a[\s\S]*?target="_blank"\s*rel="noopener noreferrer"/
    );
    expect(en.prop_build_picker_visit_maker).toContain("{name}");
  });
});
