import { describe, expect, it } from "vitest";
import { chooseStart, fetchSiteList, offersSiteList, readSiteList, sitePartUrl, SITES_URL, type ListedSite } from "./site-walk-sites";

const one: ListedSite = { id: "one", name: "First", surroundings: true, banner: false };
const two: ListedSite = { id: "two", name: "Second", surroundings: false, banner: true };

function answer(body: string, { status = 200, type = "application/json; charset=utf-8" } = {}): typeof fetch {
  return (async () => new Response(body, { status, headers: { "content-type": type } })) as unknown as typeof fetch;
}

describe("what the page shows first", () => {
  it("keeps a plan remembered in this browser, whatever the list holds", () => {
    expect(chooseStart(true, [])).toEqual({ kind: "remembered" });
    expect(chooseStart(true, [one])).toEqual({ kind: "remembered" });
    expect(chooseStart(true, [one, two])).toEqual({ kind: "remembered" });
  });

  it("opens the only site straight away", () => {
    expect(chooseStart(false, [one])).toEqual({ kind: "open", site: one });
  });

  it("lists two or more sites", () => {
    expect(chooseStart(false, [one, two])).toEqual({ kind: "list" });
  });

  it("asks for a plan file when there is no list", () => {
    expect(chooseStart(false, [])).toEqual({ kind: "card" });
  });

  it("offers the way back to the list only with two or more sites", () => {
    expect(offersSiteList([])).toBe(false);
    expect(offersSiteList([one])).toBe(false);
    expect(offersSiteList([one, two])).toBe(true);
  });
});

describe("reading the list", () => {
  it("reads the dev server's list", async () => {
    const list = await fetchSiteList(answer(JSON.stringify({ sites: [one, two] })));
    expect(list).toEqual([one, two]);
  });

  it("is empty when the read is missing, as in production or on another PC", async () => {
    expect(await fetchSiteList(answer("Not found", { status: 404, type: "text/plain" }))).toEqual([]);
    expect(await fetchSiteList(answer("<!doctype html><html></html>", { type: "text/html" }))).toEqual([]);
    expect(await fetchSiteList(answer("{ broken", {}))).toEqual([]);
    expect(await fetchSiteList((async () => Promise.reject(new TypeError("offline"))) as unknown as typeof fetch)).toEqual([]);
  });

  it("drops entries without an id or name and treats missing parts as absent", () => {
    expect(readSiteList({ sites: [{ id: "a", name: "A" }, { id: "", name: "B" }, { name: "C" }, null, 4] })).toEqual([
      { id: "a", name: "A", surroundings: false, banner: false },
    ]);
    expect(readSiteList(null)).toEqual([]);
    expect(readSiteList({ sites: {} })).toEqual([]);
  });

  it("names a part by the site's id only", () => {
    expect(sitePartUrl(one, "plan")).toBe(`${SITES_URL}/one/plan`);
    expect(sitePartUrl({ ...one, id: "a/b" }, "banner")).toBe(`${SITES_URL}/a%2Fb/banner`);
  });
});
