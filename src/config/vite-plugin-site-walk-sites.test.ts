import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import type { IncomingMessage, ServerResponse } from "node:http";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { handleSiteWalkSites, readManifest, siteWalkSitesPlugin, SITE_WALK_MANIFEST } from "./vite-plugin-site-walk-sites";

interface Answer {
  handled: boolean;
  status: number;
  type: string;
  body: string;
}

function request(url: string, { address = "::1", host = "localhost:5173", method = "GET", headers = {} as Record<string, string> } = {}) {
  return { url, method, headers: { host, ...headers }, socket: { remoteAddress: address } } as unknown as IncomingMessage;
}

async function ask(root: string, req: IncomingMessage): Promise<Answer> {
  const answer: Answer = { handled: false, status: 200, type: "", body: "" };
  const res = {
    set statusCode(value: number) {
      answer.status = value;
    },
    setHeader(name: string, value: string) {
      if (name === "Content-Type") answer.type = value;
    },
    end(body: string | Buffer) {
      answer.body = body.toString();
    },
  } as unknown as ServerResponse;
  answer.handled = await handleSiteWalkSites(req, res, root);
  return answer;
}

let root: string;
let files: string;

async function writeManifest(value: unknown): Promise<void> {
  await mkdir(path.join(root, ".local", "site-walk"), { recursive: true });
  await writeFile(path.join(root, SITE_WALK_MANIFEST), typeof value === "string" ? value : JSON.stringify(value));
}

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), "site-walk-sites-"));
  files = path.join(root, "files");
  await mkdir(files);
  await writeFile(path.join(files, "plan.json"), '{"title":"Test site"}');
  await writeFile(path.join(files, "around.json"), '{"trees":[]}');
  await writeFile(path.join(files, "banner.png"), "PNG");
  await writeFile(path.join(root, "secret.txt"), "not for the page");
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("site walk sites: dev server only", () => {
  it("applies only to the dev server and has no build, transform or preview hooks", () => {
    const plugin = siteWalkSitesPlugin(root);
    expect(plugin.apply).toBe("serve");
    expect(Object.keys(plugin).sort()).toEqual(["apply", "configureServer", "name"]);
  });
});

describe("site walk sites: the list", () => {
  it("lists ids, names and which parts exist, never a path", async () => {
    await writeManifest({
      sites: [
        { id: "one", name: "First", plan: path.join(files, "plan.json"), surroundings: path.join(files, "around.json"), banner: path.join(files, "banner.png") },
        { id: "two", name: "Second", plan: path.join(files, "plan.json") },
      ],
    });
    const answer = await ask(root, request("/__site-walk/sites"));
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({
      sites: [
        { id: "one", name: "First", surroundings: true, banner: true },
        { id: "two", name: "Second", surroundings: false, banner: false },
      ],
    });
    expect(answer.body).not.toContain(files.replace(/\\/g, "\\\\"));
    expect(answer.body).not.toContain("plan.json");
  });

  it("is an empty list when the manifest is missing", async () => {
    const answer = await ask(root, request("/__site-walk/sites"));
    expect(answer.status).toBe(200);
    expect(JSON.parse(answer.body)).toEqual({ sites: [] });
  });

  it("is an empty list when the manifest is not JSON or has no sites array", async () => {
    await writeManifest("{ not json");
    expect(JSON.parse((await ask(root, request("/__site-walk/sites"))).body)).toEqual({ sites: [] });
    await writeManifest({ sites: "nope" });
    expect(JSON.parse((await ask(root, request("/__site-walk/sites"))).body)).toEqual({ sites: [] });
  });

  it("leaves out entries without a usable id, name or absolute plan path, and repeated ids", () => {
    const plan = path.join(files, "plan.json");
    expect(
      readManifest(
        JSON.stringify({
          sites: [
            { id: "../x", name: "Bad id", plan },
            { id: "a", name: "", plan },
            { id: "b", name: "Relative", plan: "plan.json" },
            { id: "c", name: "Good", plan, banner: "relative.png" },
            { id: "c", name: "Repeat", plan },
            null,
          ],
        }),
      ),
    ).toEqual([{ id: "c", name: "Good", plan }]);
  });

  it("passes other URLs to the next middleware", async () => {
    expect((await ask(root, request("/test/site-walk"))).handled).toBe(false);
    expect((await ask(root, request("/__site-walkers"))).handled).toBe(false);
  });
});

describe("site walk sites: one part of one site", () => {
  beforeEach(async () => {
    await writeManifest({
      sites: [
        { id: "one", name: "First", plan: path.join(files, "plan.json"), surroundings: path.join(files, "around.json"), banner: path.join(files, "banner.png") },
        { id: "two", name: "Second", plan: path.join(files, "missing.json") },
      ],
    });
  });

  it("serves each part from the manifest's path", async () => {
    const plan = await ask(root, request("/__site-walk/sites/one/plan"));
    expect([plan.status, plan.body]).toEqual([200, '{"title":"Test site"}']);
    expect(plan.type).toContain("application/json");
    expect((await ask(root, request("/__site-walk/sites/one/surroundings"))).body).toBe('{"trees":[]}');
    const banner = await ask(root, request("/__site-walk/sites/one/banner"));
    expect([banner.status, banner.type, banner.body]).toEqual([200, "image/png", "PNG"]);
  });

  it("is a 404 for an unknown id, an unknown part, a part the site lacks or a missing file", async () => {
    for (const url of [
      "/__site-walk/sites/three/plan",
      "/__site-walk/sites/one/secret",
      "/__site-walk/sites/one/constructor",
      "/__site-walk/sites/one/__proto__",
      "/__site-walk/sites/two/banner",
      "/__site-walk/sites/two/plan",
      "/__site-walk/sites/one",
      "/__site-walk/sites/one/plan/extra",
    ]) {
      expect((await ask(root, request(url))).status, url).toBe(404);
    }
  });

  it("never joins anything from the URL into a path", async () => {
    for (const url of [
      "/__site-walk/sites/..%2Fsecret.txt/plan",
      "/__site-walk/sites/one/..%2F..%2Fsecret.txt",
      "/__site-walk/sites/%2E%2E/plan",
      `/__site-walk/sites/${encodeURIComponent(path.join(root, "secret.txt"))}/plan`,
      "/__site-walk/sites/../../secret.txt",
    ]) {
      const answer = await ask(root, request(url));
      expect(answer.body, url).not.toContain("not for the page");
    }
  });
});

describe("site walk sites: this computer only", () => {
  beforeEach(async () => {
    await writeManifest({ sites: [{ id: "one", name: "First", plan: path.join(files, "plan.json") }] });
  });

  it("answers loopback clients on IPv4 and IPv6", async () => {
    expect((await ask(root, request("/__site-walk/sites", { address: "127.0.0.1", host: "127.0.0.1:5173" }))).status).toBe(200);
    expect((await ask(root, request("/__site-walk/sites", { address: "::ffff:127.0.0.1" }))).status).toBe(200);
    expect((await ask(root, request("/__site-walk/sites/one/plan", { address: "::1", host: "[::1]:5173" }))).status).toBe(200);
  });

  it("refuses a client on the network, even with a local host name", async () => {
    for (const url of ["/__site-walk/sites", "/__site-walk/sites/one/plan"]) {
      const answer = await ask(root, request(url, { address: "192.168.1.20" }));
      expect(answer.status).toBe(403);
      expect(answer.body).not.toContain("First");
      expect(answer.body).not.toContain("Test site");
    }
  });

  it("refuses a network host name, a forwarded request and another site's page", async () => {
    expect((await ask(root, request("/__site-walk/sites", { host: "192.168.1.5:5173" }))).status).toBe(403);
    expect((await ask(root, request("/__site-walk/sites", { headers: { "x-forwarded-for": "8.8.8.8" } }))).status).toBe(403);
    expect((await ask(root, request("/__site-walk/sites", { headers: { "sec-fetch-site": "cross-site" } }))).status).toBe(403);
    expect((await ask(root, request("/__site-walk/sites", { headers: { "sec-fetch-site": "same-origin" } }))).status).toBe(200);
  });

  it("only reads", async () => {
    expect((await ask(root, request("/__site-walk/sites", { method: "POST" }))).status).toBe(405);
  });
});

describe("site walk people", () => {
  const people = () => path.join(root, ".local", "site-walk", "people");

  beforeEach(async () => {
    await mkdir(people(), { recursive: true });
    await writeFile(path.join(people(), "people.json"), '{"people":[{"id":"a1"}]}');
    await writeFile(path.join(people(), "a1.person"), "CRWD");
  });

  it("hands out the list and one person's file from the usual folder, with or without a manifest", async () => {
    expect(await ask(root, request("/__site-walk/people"))).toMatchObject({ status: 200, body: '{"people":[{"id":"a1"}]}' });
    expect(await ask(root, request("/__site-walk/people/a1"))).toMatchObject({ status: 200, type: "application/octet-stream", body: "CRWD" });
  });

  it("uses the manifest's own folder when it names an absolute one", async () => {
    await writeFile(path.join(files, "b2.person"), "OTHER");
    await writeManifest({ sites: [], people: files });
    expect(await ask(root, request("/__site-walk/people/b2"))).toMatchObject({ status: 200, body: "OTHER" });
    expect((await ask(root, request("/__site-walk/people/a1"))).status).toBe(404);
    await writeManifest({ sites: [], people: "files" });
    expect((await ask(root, request("/__site-walk/people/a1"))).status).toBe(200);
  });

  it("never leaves the folder or answers another computer", async () => {
    for (const url of ["/__site-walk/people/..%2F..%2F..%2Fsecret.txt", "/__site-walk/people/people.json", "/__site-walk/people/a1/x", "/__site-walk/people/nobody"])
      expect((await ask(root, request(url))).status).toBe(404);
    expect((await ask(root, request("/__site-walk/people/a1", { address: "192.168.1.20" }))).body).not.toContain("CRWD");
    expect((await ask(root, request("/__site-walk/people/a1", { host: "example.com" }))).body).not.toContain("CRWD");
  });
});
