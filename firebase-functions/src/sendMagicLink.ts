/**
 * Send Magic Link Cloud Function
 *
 * Generates a Firebase Auth magic link via Admin SDK,
 * then sends a branded email via Brevo using your custom domain.
 */

import * as functions from "firebase-functions";
import * as admin from "firebase-admin";
import { defineSecret } from "firebase-functions/params";
import { randomUUID } from "crypto";
import {
  createMagicLinkSignInState,
  redeemMagicLinkCode,
  resolveMagicLinkSignInState,
  type MagicLinkCodeRedemption,
  type MagicLinkSignInStateResult,
  type ResolvedMagicLinkSignInState,
} from "./auth/magicLinkStateStore";
import { createSignInCodeHtml } from "./email/signInEmail";
import { runAsV1 } from "./runtime/runAs";

// Brevo transactional email API endpoint
const BREVO_API_URL = "https://api.brevo.com/v3/smtp/email";
const MAGIC_LINK_SUBJECT = "Your Flow Arts Composer sign-in code";
const DEFAULT_CONTINUE_URL = "https://tkaflowarts.com/create";
const DEFAULT_SENDER_EMAIL = "noreply@tkaflowarts.com";
const DEFAULT_SENDER_NAME = "Flow Arts Composer";
const PROVIDER_TIMEOUT_MS = 10_000;
const MAGIC_LINK_STATE_PARAM = "magicLinkState";

export interface SendMagicLinkRequest {
  email: string;
  continueUrl?: string;
  /**
   * Older and current clients still send one. It is ignored: the server
   * issues the request id and returns it only to this caller, who reads it
   * from the response before redeeming.
   */
  requestId?: string;
}

export interface ResolveMagicLinkEmailRequest {
  action: "resolve-email";
  state: string;
}

export interface RedeemMagicLinkCodeRequest {
  action: "redeem-code";
  requestId: string;
  code: string;
}

type MagicLinkCallableRequest =
  | SendMagicLinkRequest
  | ResolveMagicLinkEmailRequest
  | RedeemMagicLinkCodeRequest;

export interface SendMagicLinkResponse {
  success: boolean;
  message?: string;
  error?: string;
  requestId: string;
  subject: string;
  senderEmail: string;
}

export interface ResolveMagicLinkEmailResponse {
  success: true;
  email: string;
}

export interface RedeemMagicLinkCodeResponse {
  success: true;
  customToken: string;
}

type MagicLinkCallableResponse =
  | SendMagicLinkResponse
  | ResolveMagicLinkEmailResponse
  | RedeemMagicLinkCodeResponse;

function isResolveMagicLinkEmailRequest(
  data: unknown
): data is ResolveMagicLinkEmailRequest {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { action?: unknown }).action === "resolve-email"
  );
}

function isRedeemMagicLinkCodeRequest(
  data: unknown
): data is RedeemMagicLinkCodeRequest {
  return (
    typeof data === "object" &&
    data !== null &&
    (data as { action?: unknown }).action === "redeem-code"
  );
}

type MagicLinkStage =
  | "configuration"
  | "rate_limit"
  | "state_creation"
  | "link_generation"
  | "provider_request"
  | "provider_response";

interface MagicLinkLogger {
  info(message: string, data: Record<string, unknown>): void;
  error(message: string, data: Record<string, unknown>): void;
}

export interface MagicLinkRuntime {
  brevoApiKey?: string;
  senderEmail: string;
  senderName: string;
  appCheckStatus: "verified" | "missing";
  authStatus: "authenticated" | "anonymous";
  initiatingUid: string | null;
  /** Caller address for the per-caller send limit. Never logged or stored raw. */
  callerAddress: string;
  now(): number;
  createRequestId(): string;
  createSignInState(
    email: string,
    requestId: string,
    initiatingUid: string | null,
    callerAddress: string
  ): Promise<MagicLinkSignInStateResult>;
  generateLink(
    email: string,
    settings: { url: string; handleCodeInApp: boolean }
  ): Promise<string>;
  fetch(
    input: string,
    init: RequestInit
  ): Promise<Pick<Response, "ok" | "status" | "json">>;
  logger: MagicLinkLogger;
}

export interface ResolveMagicLinkEmailRuntime {
  resolveSignInState(
    state: string
  ): Promise<ResolvedMagicLinkSignInState | null>;
}

export interface RedeemMagicLinkCodeRuntime {
  redeemCode(requestId: string, code: string): Promise<MagicLinkCodeRedemption>;
  getUser(uid: string): Promise<admin.auth.UserRecord>;
  getUserByEmail(email: string): Promise<admin.auth.UserRecord>;
  createUser(
    properties: admin.auth.CreateRequest
  ): Promise<admin.auth.UserRecord>;
  updateUser(
    uid: string,
    properties: admin.auth.UpdateRequest
  ): Promise<admin.auth.UserRecord>;
  createCustomToken(uid: string): Promise<string>;
}

/**
 * The caller's address for the per-caller send limit. Google's front end
 * appends the address it saw to X-Forwarded-For, so the last entry is the one
 * a caller cannot choose; earlier entries can be forged. Falls back to the
 * socket address, then to one shared "unknown" bucket.
 */
export function resolveCallerAddress(
  rawRequest:
    | {
        headers?: Record<string, string | string[] | undefined>;
        ip?: string;
        socket?: { remoteAddress?: string };
      }
    | undefined
): string {
  const header = rawRequest?.headers?.["x-forwarded-for"];
  const forwarded = Array.isArray(header) ? header.join(",") : header;
  const last = forwarded
    ?.split(",")
    .map((entry) => entry.trim())
    .filter(Boolean)
    .pop();
  return (
    last || rawRequest?.socket?.remoteAddress || rawRequest?.ip || "unknown"
  );
}

/** Exact origins the emailed link may return to (no wildcard subdomains). */
const CONTINUE_URL_ORIGINS = new Set([
  "https://tkaflowarts.com",
  "https://www.tkaflowarts.com",
  "https://tka-platform.pages.dev",
]);

function isAllowedContinueOrigin(origin: string): boolean {
  if (CONTINUE_URL_ORIGINS.has(origin)) return true;
  // Local dev servers: localhost on the dev port range, either scheme.
  const match = /^https?:\/\/localhost:(\d+)$/.exec(origin);
  if (!match) return false;
  const port = Number(match[1]);
  return port >= 5173 && port <= 5199;
}

/**
 * The address the emailed link returns to. A caller-chosen value is used only
 * when its origin is on the exact list above; anything else, unparsable
 * included, falls back to the default instead of failing, so a stranger cannot
 * send a branded sign-in email that lands on their own page. Not the Instagram
 * list: that one accepts every *.tkaflowarts.com host, the user-uploads host
 * among them.
 */
export function resolveContinueUrl(value: unknown): string {
  if (typeof value !== "string" || !value) return DEFAULT_CONTINUE_URL;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return DEFAULT_CONTINUE_URL;
  }
  return isAllowedContinueOrigin(url.origin) ? url.toString() : DEFAULT_CONTINUE_URL;
}

function resolveAuthHost(continueUrl: string): string {
  try {
    return new URL(continueUrl).hostname.toLowerCase();
  } catch {
    return "invalid";
  }
}

function addMagicLinkState(continueUrl: string, state: string): string {
  const url = new URL(continueUrl);
  url.searchParams.set(MAGIC_LINK_STATE_PARAM, state);
  return url.toString();
}

export type ProviderRejectionReason =
  | "provider/ip-not-authorised"
  | "provider/unauthorized"
  | "provider/rejected";

/**
 * Reads Brevo's error body for a short, recipient-free reason. Brevo answers
 * 401 both for a bad key and for a request from an address outside the
 * account's authorised-IP list; Cloud Functions has no fixed address, so the
 * second one blocks every send until IP blocking is turned off in Brevo.
 */
export async function readProviderRejection(
  response: Pick<Response, "status" | "json">
): Promise<{ providerCode: string | null; reason: ProviderRejectionReason }> {
  let body: { code?: unknown; message?: unknown } = {};
  try {
    body = ((await response.json()) ?? {}) as typeof body;
  } catch {
    body = {};
  }
  const providerCode =
    typeof body.code === "string" && /^[a-z0-9_-]{1,40}$/i.test(body.code)
      ? body.code
      : null;
  const message = typeof body.message === "string" ? body.message : "";

  if (response.status === 401 || response.status === 403) {
    return {
      providerCode,
      reason: /unrecogni[sz]ed ip/i.test(message)
        ? "provider/ip-not-authorised"
        : "provider/unauthorized",
    };
  }
  return { providerCode, reason: "provider/rejected" };
}

function safeErrorCode(error: unknown): string {
  if (error instanceof functions.https.HttpsError) {
    return `https/${error.code}`;
  }

  const candidate = (error as { code?: unknown })?.code;
  if (typeof candidate === "string" && /^[a-z0-9_/-]{1,80}$/i.test(candidate)) {
    return candidate;
  }

  if (error instanceof DOMException && error.name === "TimeoutError") {
    return "provider/timeout";
  }

  return "unknown";
}

export async function handleResolveMagicLinkEmail(
  data: ResolveMagicLinkEmailRequest,
  runtime: ResolveMagicLinkEmailRuntime
): Promise<ResolveMagicLinkEmailResponse> {
  const state = typeof data?.state === "string" ? data.state : "";
  const resolved = state ? await runtime.resolveSignInState(state) : null;

  if (!resolved) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "This sign-in link is invalid or expired"
    );
  }

  return {
    success: true,
    email: resolved.email,
  };
}

function userOwnsEmail(user: admin.auth.UserRecord, email: string): boolean {
  const normalized = email.toLowerCase();
  return (
    user.email?.toLowerCase() === normalized ||
    user.providerData.some(
      (provider) => provider.email?.toLowerCase() === normalized
    )
  );
}

async function findUserByEmail(
  email: string,
  runtime: RedeemMagicLinkCodeRuntime
): Promise<admin.auth.UserRecord | null> {
  try {
    return await runtime.getUserByEmail(email);
  } catch (error) {
    if ((error as { code?: string })?.code === "auth/user-not-found") {
      return null;
    }
    throw error;
  }
}

/**
 * Exchange the short code from the email for a Firebase custom token. This is
 * the installed-PWA path: iOS opens email links in the default browser, while
 * the code lets the original Home Screen app complete in its own storage silo.
 */
export async function handleRedeemMagicLinkCode(
  data: RedeemMagicLinkCodeRequest,
  runtime: RedeemMagicLinkCodeRuntime
): Promise<RedeemMagicLinkCodeResponse> {
  const requestId = typeof data?.requestId === "string" ? data.requestId : "";
  const code = typeof data?.code === "string" ? data.code : "";
  const redeemed = await runtime.redeemCode(requestId, code);
  if (redeemed.status === "locked") {
    // Same answer for every address, account or not. The emailed link is
    // not affected by this lock.
    throw new functions.https.HttpsError(
      "resource-exhausted",
      "Too many wrong codes. Use the link in the email, or try again in an hour."
    );
  }
  if (redeemed.status !== "redeemed") {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "This sign-in code is invalid or expired"
    );
  }

  let target: admin.auth.UserRecord;
  if (redeemed.initiatingUid) {
    target = await runtime.getUser(redeemed.initiatingUid);
    if (target.disabled) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "This sign-in code is invalid or expired"
      );
    }

    if (!userOwnsEmail(target, redeemed.email)) {
      const existing = await findUserByEmail(redeemed.email, runtime);
      if (existing && existing.uid !== target.uid) {
        throw new functions.https.HttpsError(
          "already-exists",
          "That email belongs to another account"
        );
      }
      target = await runtime.updateUser(target.uid, {
        email: redeemed.email,
        emailVerified: true,
      });
    }
  } else {
    target =
      (await findUserByEmail(redeemed.email, runtime)) ??
      (await runtime.createUser({
        email: redeemed.email,
        emailVerified: true,
      }));
  }

  if (target.disabled) {
    throw new functions.https.HttpsError(
      "failed-precondition",
      "This sign-in code is invalid or expired"
    );
  }

  return {
    success: true,
    customToken: await runtime.createCustomToken(target.uid),
  };
}

/**
 * Testable core for the callable. Logs only opaque request/provider IDs and
 * provider-neutral status; recipient addresses never enter Cloud Logging.
 */
export async function handleSendMagicLink(
  data: SendMagicLinkRequest,
  runtime: MagicLinkRuntime
): Promise<SendMagicLinkResponse> {
  const email = typeof data?.email === "string" ? data.email.trim() : "";

  if (!email) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Email is required"
    );
  }

  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(email)) {
    throw new functions.https.HttpsError(
      "invalid-argument",
      "Invalid email format"
    );
  }

  // Always issued here. A caller-chosen id let anyone redeem against states
  // they did not receive; the client reads the id back from the response.
  const requestId = runtime.createRequestId();
  const startedAt = runtime.now();
  const safeContinueUrl = resolveContinueUrl(data?.continueUrl);
  const authHost = resolveAuthHost(safeContinueUrl);
  let stage: MagicLinkStage = "configuration";
  let providerStatus: number | undefined;
  let providerCode: string | null = null;
  let providerReason: ProviderRejectionReason | null = null;

  runtime.logger.info("Magic link request started", {
    requestId,
    authHost,
    appCheck: runtime.appCheckStatus,
    auth: runtime.authStatus,
  });

  try {
    if (!runtime.brevoApiKey) {
      throw new functions.https.HttpsError(
        "failed-precondition",
        "Email service not configured"
      );
    }

    stage = "rate_limit";
    const created = await runtime.createSignInState(
      email,
      requestId,
      runtime.initiatingUid,
      runtime.callerAddress
    );
    if (created.status === "rate-limited") {
      // The limits are the same for every address, so this reveals nothing
      // about whether an account exists.
      throw new functions.https.HttpsError(
        "resource-exhausted",
        "Too many sign-in emails. Try again later."
      );
    }
    stage = "state_creation";
    const { state, oneTimeCode } = created;

    stage = "link_generation";
    const continueUrl = addMagicLinkState(safeContinueUrl, state);
    const magicLink = await runtime.generateLink(email, {
      url: continueUrl,
      handleCodeInApp: true,
    });

    const htmlContent = createSignInCodeHtml(oneTimeCode, magicLink);
    const textContent = `Your Flow Arts Composer sign-in code

${oneTimeCode}

Return to Flow Arts Composer and enter this code. It expires in 30 minutes.

Signing in in a web browser instead? Use this link:
${magicLink}

Didn't request this? Ignore it.

Flow Arts Composer
https://tkaflowarts.com`;

    stage = "provider_request";
    const response = await runtime.fetch(BREVO_API_URL, {
      method: "POST",
      headers: {
        "api-key": runtime.brevoApiKey,
        "Content-Type": "application/json",
        accept: "application/json",
      },
      body: JSON.stringify({
        sender: { name: runtime.senderName, email: runtime.senderEmail },
        to: [{ email }],
        subject: MAGIC_LINK_SUBJECT,
        htmlContent,
        textContent,
        tags: ["authentication", "magic-link"],
        headers: {
          "X-Mailin-custom": `request_id:${requestId}`,
        },
      }),
      signal: AbortSignal.timeout(PROVIDER_TIMEOUT_MS),
    });
    providerStatus = response.status;

    if (!response.ok) {
      const rejection = await readProviderRejection(response);
      providerCode = rejection.providerCode;
      providerReason = rejection.reason;
      if (rejection.reason !== "provider/rejected") {
        // Brevo refused our credentials or our server's address. Retrying
        // cannot help; this is a configuration fault on our side, so the
        // client hears "service not configured" and the reason travels in
        // the error details for its console and analytics.
        throw new functions.https.HttpsError(
          "failed-precondition",
          "Email service not configured",
          { reason: rejection.reason }
        );
      }
      throw new functions.https.HttpsError("internal", "Failed to send email", {
        reason: rejection.reason,
      });
    }

    stage = "provider_response";
    const result = (await response.json()) as { messageId?: unknown };
    if (typeof result.messageId !== "string" || !result.messageId) {
      const invalidResponse = new Error(
        "Brevo response omitted messageId"
      ) as Error & {
        code: string;
      };
      invalidResponse.code = "provider/invalid-response";
      throw invalidResponse;
    }

    runtime.logger.info("Magic link provider accepted", {
      requestId,
      providerMessageId: result.messageId,
      providerStatus,
      authHost,
      durationMs: runtime.now() - startedAt,
    });

    return {
      success: true,
      message: "Email code sent. Check your email.",
      requestId,
      subject: MAGIC_LINK_SUBJECT,
      senderEmail: runtime.senderEmail,
    };
  } catch (error: unknown) {
    const errorCode = safeErrorCode(error);
    runtime.logger.error("Magic link request failed", {
      requestId,
      stage,
      errorCode,
      providerStatus: providerStatus ?? null,
      providerCode,
      providerReason,
      authHost,
      durationMs: runtime.now() - startedAt,
    });

    if ((error as { code?: unknown })?.code === "auth/invalid-email") {
      throw new functions.https.HttpsError(
        "invalid-argument",
        "Invalid email address"
      );
    }

    if (error instanceof functions.https.HttpsError) {
      throw error;
    }

    if (errorCode === "provider/timeout") {
      throw new functions.https.HttpsError(
        "unavailable",
        "Email provider timed out"
      );
    }

    throw new functions.https.HttpsError(
      "internal",
      "Failed to send magic link"
    );
  }
}

// Bound to this function only; Secret Manager supplies it at run time.
const brevoApiKeySecret = defineSecret("BREVO_API_KEY");

/**
 * Callable endpoint for issuing a link and resolving its short-lived state.
 * The deployed name stays `sendMagicLink` so existing clients keep working.
 */
export const sendMagicLink = runAsV1({ secrets: [brevoApiKeySecret] }).https.onCall(
  async (
    data: MagicLinkCallableRequest,
    context
  ): Promise<MagicLinkCallableResponse> => {
    if (isResolveMagicLinkEmailRequest(data)) {
      return handleResolveMagicLinkEmail(data, {
        resolveSignInState: (state) => resolveMagicLinkSignInState(state),
      });
    }

    if (isRedeemMagicLinkCodeRequest(data)) {
      return handleRedeemMagicLinkCode(data, {
        redeemCode: (requestId, code) => redeemMagicLinkCode(requestId, code),
        getUser: (uid) => admin.auth().getUser(uid),
        getUserByEmail: (email) => admin.auth().getUserByEmail(email),
        createUser: (properties) => admin.auth().createUser(properties),
        updateUser: (uid, properties) =>
          admin.auth().updateUser(uid, properties),
        createCustomToken: (uid) => admin.auth().createCustomToken(uid),
      });
    }

    return handleSendMagicLink(data, {
      brevoApiKey: brevoApiKeySecret.value(),
      senderEmail: process.env.BREVO_SENDER_EMAIL || DEFAULT_SENDER_EMAIL,
      senderName: process.env.BREVO_SENDER_NAME || DEFAULT_SENDER_NAME,
      appCheckStatus: context.app ? "verified" : "missing",
      authStatus: context.auth ? "authenticated" : "anonymous",
      initiatingUid: context.auth?.uid ?? null,
      callerAddress: resolveCallerAddress(context.rawRequest),
      now: Date.now,
      createRequestId: randomUUID,
      createSignInState: (email, requestId, initiatingUid, callerAddress) =>
        createMagicLinkSignInState(
          email,
          requestId,
          initiatingUid,
          callerAddress
        ),
      generateLink: (email, settings) =>
        admin.auth().generateSignInWithEmailLink(email, settings),
      fetch: (input, init) => fetch(input, init),
      logger: {
        info: (message, fields) => functions.logger.info(message, fields),
        error: (message, fields) => functions.logger.error(message, fields),
      },
    });
  }
);
