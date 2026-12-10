/**
 * Rate-limit bucket identity.
 *
 * Until 2026-12-05 `withRateLimit` keyed its buckets on `event.url.pathname`,
 * the CONCRETE request path, so on a route with a caller-supplied parameter
 * every value was a fresh bucket, and on any route every percent-encoded
 * spelling of the path was one too (SvelteKit routes on the decoded path). An
 * IPv6 caller also got a fresh bucket per address inside its own /64.
 *
 * Fixed in codex/tonight-sana-site: the bucket is the matched route id plus,
 * for IP keys, the full IPv4 address or the IPv6 /64 prefix. These tests drive
 * the shipped helper through its in-memory backend (no Worker binding).
 */
import { describe, expect, it } from "vitest";
import { RATE_LIMITS } from "#lib/server/security/rate-limiter.js";
import {
  clientAddressKey,
  rateLimitScope,
  withRateLimit,
} from "#lib/server/security/withRateLimit.js";
import { fakeEvent, hashForIndex } from "./helpers/fake-request-event";

const QR_ROUTE = "/api/qr-video/[hash]";

/**
 * Drive one request through the guard; true means the caller was blocked.
 * The in-memory window is module state shared by every test in this file, so
 * each test uses its own caller address.
 */
async function attempt(
  pathname: string,
  clientAddress: string,
  routeId: string | null = QR_ROUTE
): Promise<boolean> {
  const blocked = await withRateLimit(
    fakeEvent({
      url: `https://tkaflowarts.com${pathname}`,
      method: "PUT",
      clientAddress,
      routeId,
    }),
    RATE_LIMITS.GENERAL,
    "ip"
  );
  return blocked !== null;
}

/** Index of the first blocked request, or -1. */
async function firstBlocked(
  paths: (i: number) => string,
  address: (i: number) => string,
  routeId: (i: number) => string | null = () => QR_ROUTE
): Promise<number> {
  for (let i = 0; i < RATE_LIMITS.GENERAL.maxRequests + 5; i++) {
    if (await attempt(paths(i), address(i), routeId(i))) return i;
  }
  return -1;
}

describe("withRateLimit bucket identity (in-memory fallback backend)", () => {
  it("enforces the preset ceiling when the path is constant", async () => {
    const path = `/api/qr-video/${hashForIndex(1)}`;
    expect(
      await firstBlocked(
        () => path,
        () => "198.51.100.1"
      )
    ).toBe(RATE_LIMITS.GENERAL.maxRequests);
  });

  it("FIXED: varying the path parameter no longer escapes the limit", async () => {
    expect(
      await firstBlocked(
        (i) => `/api/qr-video/${hashForIndex(1_000 + i)}`,
        () => "198.51.100.2"
      )
    ).toBe(RATE_LIMITS.GENERAL.maxRequests);
  });

  it("two spellings of one route share a bucket", async () => {
    // `/api/tika/%61sk` reaches the same handler as `/api/tika/ask`; SvelteKit
    // reports the same route id for both.
    expect(
      await firstBlocked(
        (i) => (i % 2 === 0 ? "/api/tika/ask" : "/api/tika/%61sk"),
        () => "198.51.100.3",
        () => "/api/tika/ask"
      )
    ).toBe(RATE_LIMITS.GENERAL.maxRequests);
  });

  it("two addresses in one IPv6 /64 share a bucket", async () => {
    expect(
      await firstBlocked(
        () => "/api/thumbnail",
        (i) => `2001:db8:abcd:12::${(i + 1).toString(16)}`,
        () => "/api/thumbnail"
      )
    ).toBe(RATE_LIMITS.GENERAL.maxRequests);
  });

  it("two different IPv6 /64s do not share a bucket", async () => {
    for (let i = 0; i < RATE_LIMITS.GENERAL.maxRequests; i++) {
      expect(
        await attempt("/api/thumbnail", "2001:db8:aaaa:1::1", "/api/thumbnail")
      ).toBe(false);
    }
    expect(
      await attempt("/api/thumbnail", "2001:db8:aaaa:2::1", "/api/thumbnail")
    ).toBe(false);
    expect(
      await attempt("/api/thumbnail", "2001:db8:aaaa:1::99", "/api/thumbnail")
    ).toBe(true);
  });

  it("IPv4 is unchanged: each full address is its own bucket", async () => {
    for (let i = 0; i < RATE_LIMITS.GENERAL.maxRequests; i++) {
      await attempt("/api/visit", "203.0.113.10", "/api/visit");
    }
    expect(await attempt("/api/visit", "203.0.113.10", "/api/visit")).toBe(true);
    expect(await attempt("/api/visit", "203.0.113.11", "/api/visit")).toBe(false);
  });

  it("two different routes do not share a bucket", async () => {
    for (let i = 0; i < RATE_LIMITS.GENERAL.maxRequests; i++) {
      await attempt("/api/visit", "203.0.113.20", "/api/visit");
    }
    expect(await attempt("/api/visit", "203.0.113.20", "/api/visit")).toBe(true);
    expect(
      await attempt(
        "/api/software-submissions",
        "203.0.113.20",
        "/api/software-submissions"
      )
    ).toBe(false);
  });

  it("FIXED: the admin route's per-user preset no longer splits per target", async () => {
    const adminUid = "admin-uid-fixed";
    let blocked = 0;
    for (let i = 0; i < RATE_LIMITS.ADMIN.maxRequests * 3; i++) {
      const response = await withRateLimit(
        fakeEvent({
          url: `https://tkaflowarts.com/api/admin/user-auth/target-uid-${i}`,
          method: "GET",
          clientAddress: "198.51.100.4",
          routeId: "/api/admin/user-auth/[uid]",
        }),
        RATE_LIMITS.ADMIN,
        "user",
        adminUid
      );
      if (response !== null) blocked++;
    }
    expect(blocked).toBe(RATE_LIMITS.ADMIN.maxRequests * 2);
  });
});

describe("in-memory bucket registry growth", () => {
  it("retains one entry per distinct identifier seen inside the cleanup interval", async () => {
    const { checkRateLimit } =
      await import("#lib/server/security/rate-limiter.js");

    // checkRateLimit's Map is private, so measure the observable consequence:
    // every distinct identifier is still allowed on its first call. With route
    // ids as the scope, path values no longer mint identifiers.
    let allowed = 0;
    for (let i = 0; i < 5_000; i++) {
      if (
        checkRateLimit(
          `/api/qr-video/${hashForIndex(i)}:ip:198.51.100.9`,
          RATE_LIMITS.GENERAL
        ).allowed
      ) {
        allowed++;
      }
    }
    expect(allowed).toBe(5_000);
  });
});

describe("bucket key parts", () => {
  it("uses the route id, and the path only when no route matched", () => {
    const matched = fakeEvent({
      url: "https://tkaflowarts.com/api/qr-video/abc",
      routeId: QR_ROUTE,
    });
    const unmatched = fakeEvent({
      url: "https://tkaflowarts.com/api/qr-video/abc",
    });
    expect(rateLimitScope(matched)).toBe(QR_ROUTE);
    expect(rateLimitScope(unmatched)).toBe("/api/qr-video/abc");
  });

  it("maps addresses to their bucket", () => {
    expect(clientAddressKey("203.0.113.7")).toBe("203.0.113.7");
    expect(clientAddressKey("2001:db8:abcd:12::1")).toBe(
      "2001:db8:abcd:12::/64"
    );
    expect(clientAddressKey("2001:0DB8:ABCD:0012:ffff:0:0:1")).toBe(
      "2001:db8:abcd:12::/64"
    );
    expect(clientAddressKey("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(clientAddressKey("::1")).toBe("0:0:0:0::/64");
    expect(clientAddressKey("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(clientAddressKey("::ffff:198.51.100.7")).toBe("198.51.100.7");
    expect(clientAddressKey("not-an-address")).toBe("not-an-address");
    expect(clientAddressKey("1:2:3:4:5:6:7:8:9")).toBe("1:2:3:4:5:6:7:8:9");
  });
});
