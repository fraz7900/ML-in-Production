import { AccessRefusal, CallIneligibleReason, TalkRefusalCode, type ExistingAccountValue } from "@yaarian/shared";
import { z } from "zod";

/** Fixed error codes the backend may return in `{ "error": <code> }` (T-009), plus two client-side ones. */
const SERVER_ERROR_CODES = z.enum([
  "bad_request",
  "invalid_request",
  "unauthorized",
  "not_found",
  "conflict",
  "receipt_expired",
  "rate_limited",
  "internal",
]);

/** Strict: `{ error: <fixed code> }` and nothing else; any other body is treated as malformed. */
export const ErrorBody = z.strictObject({ error: z.union([CallIneligibleReason, TalkRefusalCode, AccessRefusal, SERVER_ERROR_CODES]) });

export type ApiErrorCode =
  | AccessRefusal
  | CallIneligibleReason
  | TalkRefusalCode
  | z.infer<typeof SERVER_ERROR_CODES>
  /** The network call itself failed (offline, DNS, TLS). */
  | "network"
  /** The server answered with a body that fails the shared schema. */
  | "invalid_response";

/** Carries only a fixed code and the HTTP status: never a body, token or user text. */
export class ApiError extends Error {
  readonly code: ApiErrorCode;
  readonly status: number;

  constructor(code: ApiErrorCode, status: number) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
  }
}

/** The error of a request that asked for the raw `Retry-After` header and got one; every other error has no such field. */
export class RetryAfterApiError extends ApiError {
  readonly retryAfter: string;

  constructor(code: ApiErrorCode, status: number, retryAfter: string) {
    super(code, status);
    this.retryAfter = retryAfter;
  }
}

/** The status our server sends with each word that leads to a specific act or advice. */
const STATUS_OF: Partial<Record<ApiErrorCode, number>> = {
  unauthorized: 401,
  suspended: 403,
  client_too_old: 403,
  invitation_required: 403,
  conflict: 409,
  email_not_confirmed: 409,
  rate_limited: 429,
  day_limit: 429,
  person_limit: 429,
};

/**
 * The word of a failure, as far as it may be acted on: one of the words above counts only with its own status
 * (F-T-048-447). With another one it says no more than that something failed.
 */
export function wordOf(failure: unknown): ApiErrorCode {
  if (!(failure instanceof ApiError)) return "internal";
  const status = STATUS_OF[failure.code];
  return status === undefined || status === failure.status ? failure.code : "internal";
}

/** A registration's 409 that names the phone's account. The value is never logged, stored or shown. */
export class ExistingAccountError extends ApiError {
  readonly existingAccount: ExistingAccountValue;

  constructor(existingAccount: ExistingAccountValue) {
    super("conflict", 409);
    this.existingAccount = existingAccount;
  }
}

/** An endpoint-specific strict error schema (e.g. the confirm endpoint's); any body outside it is `internal`. */
export type ErrorBodySchema = z.ZodType<{ error: ApiErrorCode }>;

export function errorCodeFromBody(body: unknown, schema: ErrorBodySchema = ErrorBody): ApiErrorCode {
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data.error : "internal";
}
