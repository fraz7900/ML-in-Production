import { CallIneligibleReason } from "@yaarian/shared";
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
export const ErrorBody = z.strictObject({ error: z.union([CallIneligibleReason, SERVER_ERROR_CODES]) });

export type ApiErrorCode =
  | CallIneligibleReason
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

/** An endpoint-specific strict error schema (e.g. the confirm endpoint's); any body outside it is `internal`. */
export type ErrorBodySchema = z.ZodType<{ error: ApiErrorCode }>;

export function errorCodeFromBody(body: unknown, schema: ErrorBodySchema = ErrorBody): ApiErrorCode {
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data.error : "internal";
}

const HTTP_SERVER_ERROR = 500;
const AMBIGUOUS_CODES: ReadonlySet<string> = new Set(["network", "internal", "invalid_response"]);

/** After these failures the server may or may not have applied the change, so the truth must be re-read. */
export function isAmbiguousFailure(failure: unknown): boolean {
  if (!(failure instanceof ApiError)) return true;
  return failure.status === 0 || failure.status >= HTTP_SERVER_ERROR || AMBIGUOUS_CODES.has(failure.code);
}
