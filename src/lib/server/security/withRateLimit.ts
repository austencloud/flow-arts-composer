/**
 * Reusable rate limit guard for API endpoints.
 *
 * Call at the top of a request handler. Returns null if allowed,
 * or a 429 Response if the caller has exceeded the limit.
 *
 * Async because the durable backend (Cloudflare's native ratelimit binding) is
 * async. When the preset names a `binding` and that binding is present on
 * the Worker's env, it enforces the limit cross-isolate; otherwise the call falls
 * back to the in-memory sliding window (see rate-limiter.ts).
 *
 * Usage:
 *   const blocked = await withRateLimit(event, RATE_LIMITS.AI_CHAT, 'user', uid);
 *   if (blocked) return blocked;
 */

import type { RequestEvent } from "@sveltejs/kit";
import {
  checkRateLimit,
  rateLimitResponse,
  type RateLimitConfig,
  type CfRateLimiter,
} from "./rate-limiter";
import { workerEnv } from "../cloudflare/worker-env";

/**
 * The bucket's route part: the matched route id (`/api/qr-video/[hash]`), not
 * the concrete path. Keying on `event.url.pathname` gave one caller a fresh
 * allowance per path parameter value and per percent-encoded spelling of the
 * same path, since SvelteKit routes on the decoded path. The pathname is only
 * the fallback for an event with no matched route.
 */
export function rateLimitScope(event: RequestEvent): string {
  return event.route?.id ?? event.url.pathname;
}

/**
 * The bucket's address part. IPv4 stays the full address. An IPv6 caller is
 * keyed by its /64 prefix, because one subscriber line usually owns a whole /64
 * and could otherwise rotate through endless addresses. IPv4-mapped IPv6
 * (`::ffff:198.51.100.7`) is treated as the IPv4 address. Anything that does
 * not parse is used as given.
 */
export function clientAddressKey(address: string): string {
  if (!address.includes(":")) return address;
  const bare = address.toLowerCase().replace(/%.*$/, "");

  const mapped =
    /^(?:(?:0{1,4}:){5}|::(?:0{1,4}:)?)ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(
      bare
    );
  if (mapped) return mapped[1]!;
  if (bare.includes(".")) return address;

  const halves = bare.split("::");
  if (halves.length > 2) return address;
  const head = halves[0] ? halves[0].split(":") : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return address;
  const groups = [...head, ...Array<string>(missing).fill("0"), ...tail];
  if (!groups.every((group) => /^[0-9a-f]{1,4}$/.test(group))) return address;

  const prefix = groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(":");
  return `${prefix}::/64`;
}

/**
 * Apply rate limiting to a request.
 *
 * @param event - SvelteKit request event
 * @param config - Rate limit preset (from RATE_LIMITS)
 * @param keyType - 'ip' uses client IP; 'user' and 'key' use a supplied identifier
 * @param keyValue - Required when keyType is 'user' or 'key'
 * @returns null if allowed, 429 Response if blocked
 */
export function withRateLimit(
  event: RequestEvent,
  config: RateLimitConfig,
  keyType: "ip",
): Promise<Response | null>;
export function withRateLimit(
  event: RequestEvent,
  config: RateLimitConfig,
  keyType: "user",
  uid: string,
): Promise<Response | null>;
export function withRateLimit(
  event: RequestEvent,
  config: RateLimitConfig,
  keyType: "key",
  key: string,
): Promise<Response | null>;
export async function withRateLimit(
  event: RequestEvent,
  config: RateLimitConfig,
  keyType: "ip" | "user" | "key",
  keyValue?: string,
): Promise<Response | null> {
  const prefix = rateLimitScope(event);
  const identifier =
    keyType === "ip"
      ? `${prefix}:ip:${clientAddressKey(event.getClientAddress())}`
      : `${prefix}:${keyType}:${keyValue ?? "missing"}`;

  // Prefer the native Cloudflare ratelimit binding (cross-isolate) when this
  // preset declares one and it's wired on the Worker's env at runtime.
  const env = workerEnv() as Record<string, unknown> | undefined;
  const limiter =
    config.binding && env
      ? (env[config.binding] as CfRateLimiter | undefined)
      : undefined;
  if (limiter?.limit) {
    const { success } = await limiter.limit({ key: identifier });
    // The binding doesn't expose resetAt; approximate Retry-After from the window.
    return success ? null : rateLimitResponse(Date.now() + config.windowMs);
  }

  // Fallback: in-memory window (dev, or presets without a binding).
  const result = checkRateLimit(identifier, config);
  if (!result.allowed) {
    return rateLimitResponse(result.resetAt);
  }
  return null;
}
