import { CallIneligibleReason } from "@yaarian/shared";
import { z } from "zod";

/** Fixed error codes the backend may return in `{ "error": <code> }` (T-009), plus two client-side ones. */
const SERVER_ERROR_CODES = z.enum([
  "invalid_request",
  "unauthorized",
  "not_found",
  "conflict",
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
  /** The raw `Retry-After` header, only when the request asked for it (`exposeRetryAfter`); otherwise null. */
  readonly retryAfter: string | null;

  constructor(code: ApiErrorCode, status: number, retryAfter: string | null = null) {
    super(code);
    this.name = "ApiError";
    this.code = code;
    this.status = status;
    this.retryAfter = retryAfter;
  }
}

export function errorCodeFromBody(body: unknown): ApiErrorCode {
  const parsed = ErrorBody.safeParse(body);
  return parsed.success ? parsed.data.error : "internal";
}
