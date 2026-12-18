/**
 * A guest's sequences ride in the address (shared/carry), and nothing about
 * them may be stored on our side. Every place that sends the address away
 * cuts the carry out first, and keeps everything else as it was.
 */
import { describe, expect, it, vi } from "vitest";
import type { CaptureResult } from "posthog-js";

vi.mock("$app/env", () => ({ browser: true }));
vi.mock("$app/env/public", async () => {
  const { envModule } = await import("#test-helpers/env-module.js");
  return envModule({ PUBLIC_POSTHOG_KEY: "test-key" });
});
vi.mock("#lib/shared/foundation/services/device-id.js", () => ({
  getDeviceId: () => "device-1",
}));
vi.mock("posthog-js", () => ({
  default: { init: vi.fn(), reloadFeatureFlags: vi.fn() },
}));

const { stripCarryParam, resetCarryHeldForTests } =
  await import("#lib/shared/carry/carry-param.js");
const { redactCarryFromEvent } =
  await import("#lib/shared/analytics/services/posthog.js");

const VALUE = "d1%3AeJyrVkrOzytJzSvxSs1MUbJSMjI2NFKqBQBPxwbj";
const RAW_VALUE = "d1:eJyrVkrOzytJzSvxSs1MUbJSMjI2NFKqBQBPxwbj";
const SECRET = "eJyrVkrOzytJzSvxSs1MUbJSMjI2NFKqBQBPxwbj";

describe("stripCarryParam", () => {
  it.each([
    [`https://a.test/create?carry=${VALUE}`, "https://a.test/create"],
    [`https://a.test/create?carry=${VALUE}&x=1`, "https://a.test/create?x=1"],
    [`https://a.test/create?x=1&carry=${VALUE}`, "https://a.test/create?x=1"],
    [
      `https://a.test/create?x=1&carry=${VALUE}&y=a+b`,
      "https://a.test/create?x=1&y=a+b",
    ],
    [`/create?carry=${VALUE}#top`, "/create#top"],
    [`/create?carry=${RAW_VALUE}`, "/create"],
    [
      `/login?next=%2Fcreate%3Fx%3D1%26carry%3D${VALUE.replace("%", "%25")}`,
      "/login?next=%2Fcreate%3Fx%3D1",
    ],
    [
      `a:href="/create?carry=${VALUE}"nth-child="2"`,
      'a:href="/create"nth-child="2"',
    ],
    ["/create?scarry=1&carryx=2", "/create?scarry=1&carryx=2"],
  ])("%s", (input, expected) => {
    expect(stripCarryParam(input)).toBe(expected);
  });
});

describe("analytics before_send", () => {
  it("cuts the carry from every field an event holds and keeps the event", () => {
    const at = `https://tkaflowarts.com/create/construct?carry=${VALUE}&x=1`;
    const event = {
      uuid: "u",
      event: "$pageview",
      properties: {
        $current_url: at,
        $referrer: at,
        $initial_current_url: at,
        $initial_referrer: at,
        $session_entry_url: at,
        $session_entry_referrer: at,
        $pathname: "/create/construct",
        $elements_chain: `a:href="/create?carry=${VALUE}"`,
      },
      $set: { $current_url: at },
      $set_once: { $initial_current_url: at, $initial_referrer: at },
    } as unknown as CaptureResult;

    const out = redactCarryFromEvent(event);
    expect(out).toBe(event);
    expect(JSON.stringify(out)).not.toContain(SECRET);
    expect(out!.properties.$current_url).toBe(
      "https://tkaflowarts.com/create/construct?x=1"
    );
  });

  function snapshotAt(at: string) {
    return {
      uuid: "u",
      event: "$snapshot",
      properties: {
        $snapshot_data: [
          { type: 4, data: { href: at, width: 412, height: 860 } },
          { type: 5, data: { tag: "$pageview", payload: { href: at } } },
          {
            type: 2,
            data: {
              node: {
                childNodes: [{ attributes: { href: at }, childNodes: [] }],
              },
            },
          },
        ],
      },
    } as unknown as CaptureResult;
  }

  it("cuts it from the replay's own page events on a page that held a carry", () => {
    resetCarryHeldForTests(true);
    const event = snapshotAt(`https://tkaflowarts.com/create?carry=${VALUE}`);
    expect(JSON.stringify(redactCarryFromEvent(event))).not.toContain(SECRET);
    resetCarryHeldForTests(false);
  });

  it("does not walk a replay batch on a page that never held a carry", () => {
    resetCarryHeldForTests(false);
    let reads = 0;
    const data = new Proxy([] as unknown[], {
      get(target, key, receiver) {
        reads += 1;
        return Reflect.get(target, key, receiver);
      },
      ownKeys(target) {
        reads += 1;
        return Reflect.ownKeys(target);
      },
    });
    const event = {
      uuid: "u",
      event: "$snapshot",
      properties: { $snapshot_data: data },
    } as unknown as CaptureResult;
    expect(redactCarryFromEvent(event)).toBe(event);
    expect(reads).toBe(0);
  });

  it("cuts an old carry from $initial_current_url without the flag", () => {
    resetCarryHeldForTests(false);
    const at = `https://tkaflowarts.com/create?carry=${VALUE}`;
    const event = {
      uuid: "u",
      event: "$pageview",
      properties: { $current_url: "https://tkaflowarts.com/" },
      $set_once: { $initial_current_url: at },
    } as unknown as CaptureResult;
    const out = redactCarryFromEvent(event);
    expect(JSON.stringify(out)).not.toContain(SECRET);
    expect(out!.$set_once!.$initial_current_url).toBe(
      "https://tkaflowarts.com/create"
    );
  });

  it("passes a rejected event through as rejected", () => {
    expect(redactCarryFromEvent(null)).toBeNull();
  });
});

describe("error reports", () => {
  it("a bug report built while the carry is in the address leaves it out", async () => {
    const { ErrorHandler } =
      await import("#lib/shared/application/services/error-handler.js");
    vi.stubGlobal("window", {
      location: { href: `https://tkaflowarts.com/create?carry=${VALUE}&x=1` },
    });
    try {
      const report = (
        new ErrorHandler() as unknown as {
          buildErrorReport(error: unknown): string;
        }
      ).buildErrorReport({
        id: "e1",
        message: "boom",
        timestamp: new Date(0),
        context: { additionalData: { url: `/create?carry=${VALUE}` } },
      });
      expect(report).toContain("https://tkaflowarts.com/create?x=1");
      expect(report).not.toContain(SECRET);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
