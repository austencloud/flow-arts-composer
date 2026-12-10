import { describe, expect, it } from "vitest";
import {
  shareChoiceIn,
  shareChoicesFor,
  type ShareMenu,
} from "./share-choices.js";

const MENUS: ShareMenu[] = ["viewer", "create"];

describe("share choices", () => {
  // Both menus key their buttons by choice, so a choice listed twice would
  // throw the moment Share opens rather than show twice.
  it.each(MENUS)("the %s menu offers each choice once", (menu) => {
    const ids = shareChoicesFor(menu).map((choice) => choice.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("leaves out a choice the host cannot run, keeping the order", () => {
    const ids = shareChoicesFor("create", (id) => id !== "send-friend").map(
      (choice) => choice.id
    );
    expect(ids).not.toContain("send-friend");
    expect(ids.indexOf("copy-link")).toBeLessThan(ids.indexOf("download"));
  });

  it("gives a choice outside the row the same words as the row would", () => {
    const fromRow = shareChoicesFor("create").find(
      (choice) => choice.id === "publish"
    );
    expect(shareChoiceIn("create", "publish")).toEqual(fromRow);
  });
});
