/**
 * Minimal RequestEvent doubles for handler-level audit tests.
 *
 * Only the members the audited handlers actually touch are provided; the cast
 * keeps the call sites honest about which handler contract is being exercised
 * without dragging SvelteKit's full runtime into a node test.
 */
import type { RequestEvent } from "@sveltejs/kit";
import { setWorkerEnv } from "#test-helpers/worker-env.js";

export interface FakeEventOptions {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: BodyInit | null;
  params?: Record<string, string>;
  clientAddress?: string;
  /** The matched route id SvelteKit would set, e.g. `/api/qr-video/[hash]`. */
  routeId?: string | null;
  /** The Worker bindings `workerEnv()` returns for this request. */
  workerEnv?: Partial<Cloudflare.Env>;
}

export function fakeEvent(options: FakeEventOptions): RequestEvent {
  const url = new URL(options.url);
  const request = new Request(url, {
    method: options.method ?? "POST",
    headers: options.headers,
    body: options.body ?? undefined,
  });

  setWorkerEnv(options.workerEnv);

  return {
    url,
    request,
    params: options.params ?? {},
    route: { id: options.routeId ?? null },
    getClientAddress: () => options.clientAddress ?? "203.0.113.7",
  } as unknown as RequestEvent;
}

/** 64 lowercase hex characters, deterministic per index. */
export function hashForIndex(index: number): string {
  return index.toString(16).padStart(64, "0");
}
