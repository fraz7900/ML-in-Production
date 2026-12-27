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

/** The words that the app itself gives a failure; every other one is the server's. */
type OwnWord = "network" | "invalid_response";

/** Every word of the server with the statuses that it sends it with. The type keeps the list whole. */
export const STATUS_OF: Record<Exclude<ApiErrorCode, OwnWord>, readonly number[]> = {
  bad_request: [400, 413, 415], // also the fallback for a request the server cannot take in
  invalid_request: [400],
  unauthorized: [401],
  client_too_old: [403],
  invitation_required: [403],
  suspended: [403, 409], // 409: a call that the friend's suspension refuses
  not_accepted: [403, 409],
  ring_expired: [403, 409],
  not_found: [404],
  conflict: [409],
  email_not_confirmed: [409],
  not_available: [409],
  practice_off: [409],
  not_participant: [409],
  not_friends: [409],
  blocked: [409],
  not_adult: [409],
  not_warmed_up: [409],
  no_mutual_consent: [409],
  receiving_off: [409],
  quiet_hours: [409],
  receipt_expired: [410],
  rate_limited: [429],
  day_limit: [429],
  person_limit: [429],
  internal: [500, 503],
};

const isOwn = (code: ApiErrorCode): code is OwnWord => code === "network" || code === "invalid_response";

/**
 * The word of a failure, as far as it may be acted on: a server's word counts only with a status that the server sends it
 * with (F-T-048-447, F-T-051-359). With another one it says no more than that something failed.
 */
export function wordOf(failure: unknown): ApiErrorCode {
  if (!(failure instanceof ApiError)) return "internal";
  const { code, status } = failure;
  return isOwn(code) || STATUS_OF[code].includes(status) ? code : "internal";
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
