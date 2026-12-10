/**
 * Deploy-manifest guard: fails when a function forgets its run-as account, or
 * when a payment or email key goes back to being a plain setting.
 *
 * It loads the functions index the way the deploy tool does and reads each
 * exported function's __endpoint, the record `firebase deploy` turns into the
 * deployed function. No network, no keys: defineSecret only records a name.
 */

import * as fs from "fs";
import * as path from "path";

import { RUN_AS_SERVICE_ACCOUNT } from "./runtime/runAs";

const PAYMENT_KEYS = ["STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET"];
const KEY_SECRETS = [...PAYMENT_KEYS, "BREVO_API_KEY"];

// Stripe checkout is switched off (see index.ts, Austen's decision of
// 2026-12-05), so no exported function holds a payment key. The only functions
// allowed to see each key:
const EXPECTED_KEY_SECRETS: Record<string, string[]> = {
  sendMagicLink: ["BREVO_API_KEY"],
};

// Exported functions with Stripe checkout switched off.
const EXPECTED_EXPORT_COUNT = 87;

type Endpoint = {
  serviceAccountEmail?: unknown;
  secretEnvironmentVariables?: Array<{ key: string }>;
  environmentVariables?: Record<string, unknown>;
};

function loadEndpoints(): Record<string, Endpoint | undefined> {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const index = require("./index") as Record<string, unknown>;
  const out: Record<string, Endpoint | undefined> = {};
  for (const [name, value] of Object.entries(index)) {
    out[name] = (value as { __endpoint?: Endpoint } | null)?.__endpoint;
  }
  return out;
}

describe("deploy manifest", () => {
  const endpoints = loadEndpoints();
  const names = Object.keys(endpoints);

  it("finds the exported functions", () => {
    // Guard against a load that silently exports nothing.
    expect(names.length).toBeGreaterThan(80);
  });

  it("exports the expected number of functions, none of them Stripe checkout", () => {
    expect(names.length).toBe(EXPECTED_EXPORT_COUNT);
    for (const name of [
      "createMerchCheckout",
      "createCartCheckout",
      "createDonationCheckout",
      "handleMerchWebhook",
    ]) {
      expect(names).not.toContain(name);
    }
  });

  it("every export is a function with a deploy endpoint", () => {
    const missing = names.filter((name) => !endpoints[name]);
    expect(missing).toEqual([]);
  });

  it("every function runs as the run-as account", () => {
    const wrong = names
      .filter((name) => endpoints[name]?.serviceAccountEmail !== RUN_AS_SERVICE_ACCOUNT)
      .map((name) => `${name}: ${String(endpoints[name]?.serviceAccountEmail)}`);
    expect(wrong).toEqual([]);
  });

  it("payment and email keys are secrets on only the functions that use them", () => {
    const actual: Record<string, string[]> = {};
    for (const name of names) {
      const keys = (endpoints[name]?.secretEnvironmentVariables ?? [])
        .map((secret) => secret.key)
        .filter((key) => KEY_SECRETS.includes(key))
        .sort();
      if (keys.length > 0) actual[name] = keys;
    }
    const expected = Object.fromEntries(
      Object.entries(EXPECTED_KEY_SECRETS).map(([name, keys]) => [name, [...keys].sort()])
    );
    expect(actual).toEqual(expected);
  });

  it("no function carries a key as a plain environment variable", () => {
    const leaks = names.filter((name) =>
      Object.keys(endpoints[name]?.environmentVariables ?? {}).some((key) =>
        KEY_SECRETS.includes(key)
      )
    );
    expect(leaks).toEqual([]);
  });

  it("the keys are declared only as secrets", () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { declaredParams } = require("firebase-functions/params") as {
      declaredParams: Array<{ name: string; toSpec(): { type?: string } }>;
    };
    const declared = declaredParams.filter((param) => KEY_SECRETS.includes(param.name));
    // The payment keys are declared only in the switched-off Stripe files, so
    // they may be absent; the email key must be there.
    const declaredNames = declared.map((param) => param.name);
    expect(declaredNames.filter((name) => !PAYMENT_KEYS.includes(name))).toEqual([
      "BREVO_API_KEY",
    ]);
    for (const param of declared) {
      expect({ name: param.name, type: param.toSpec().type }).toEqual({
        name: param.name,
        type: "secret",
      });
    }
  });

  it("no source file reads a key from process.env", () => {
    const pattern = new RegExp(`process\\.env\\.(${KEY_SECRETS.join("|")})\\b`);
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) walk(full);
        else if (entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
          if (pattern.test(fs.readFileSync(full, "utf8"))) offenders.push(full);
        }
      }
    };
    walk(__dirname);
    expect(offenders).toEqual([]);
  });
});
