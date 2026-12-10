import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { ACTION_ICONS, actionIconClass, type ActionIconName } from "./action-icons";

// A misspelt or retired Font Awesome name draws an empty box with no error,
// so check every mapped picture against the stylesheet the app serves.
const servedCss = readFileSync(
  resolve(process.cwd(), "static/fonts/css/fontawesome.min.css"),
  "utf8"
);
const servedNames = new Set(
  [...servedCss.matchAll(/^\.(fa-[a-z0-9-]+)\s*[,{]/gm)].map((m) => m[1])
);

describe("action icons", () => {
  it("maps every action to a picture the app actually serves", () => {
    const missing = Object.entries(ACTION_ICONS)
      .filter(([, spec]) => !servedNames.has(spec.fa))
      .map(([name, spec]) => `${name}: ${spec.fa}`);
    expect(missing).toEqual([]);
  });

  it("gives each picture one meaning", () => {
    const pictures = Object.values(ACTION_ICONS).map((spec) => spec.fa);
    expect(new Set(pictures).size).toBe(pictures.length);
  });

  it("never lists a chosen picture as one it replaces", () => {
    const chosen = new Set<string>(Object.values(ACTION_ICONS).map((spec) => spec.fa));
    const clashes = Object.values(ACTION_ICONS)
      .flatMap((spec) => spec.replaces)
      .filter((old) => chosen.has(old));
    expect(clashes).toEqual([]);
  });

  it("turns only navigation around in right to left", () => {
    const mirrored = (Object.keys(ACTION_ICONS) as ActionIconName[]).filter(
      (name) => actionIconClass(name).includes("icon-mirror-rtl")
    );
    expect(mirrored.sort()).toEqual(
      ["back", "external", "forward", "redo", "undo"].sort()
    );
  });
});
