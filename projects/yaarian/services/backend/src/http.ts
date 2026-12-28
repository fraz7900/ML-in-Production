import type { CallIneligibleReason, CallRefusalReason, TalkRefusalCode } from "@yaarian/shared";
import type { FastifyRequest } from "fastify";
import { z } from "zod";

export const ERROR_CODES = [
  "bad_request", "invalid_request", "unauthorized", "not_found", "conflict", "rate_limited", "receipt_expired",
  "internal", "startup_failed", "runtime_failed", "invitation_required", "client_too_old",
  "files_full",
] as const;
export const LIST_LIMIT = 200;

export function listResponse<S extends z.ZodType>(item: S, items: unknown) {
  return z.strictObject({ items: z.array(item).max(LIST_LIMIT) }).parse({ items });
}

// What pg and pg-pool say when no connection was to be had in time, with the word the log gets for each (F-T-051-348).
// Nothing has begun then, so the client is told 503: the pool was full, or the database did not complete a connection.
type NoConnectionWord = "database_pool_full" | "database_no_answer";
const NO_CONNECTION = new Map<string, NoConnectionWord>([
  ["timeout exceeded when trying to connect", "database_pool_full"],
  ["Connection terminated due to connection timeout", "database_no_answer"],
]);

export function noConnectionWord(error: unknown): NoConnectionWord | undefined {
  try {
    return error instanceof Error ? NO_CONNECTION.get(error.message) : undefined;
  } catch {
    return undefined;
  }
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: (typeof ERROR_CODES)[number] | CallIneligibleReason | TalkRefusalCode,
    readonly commit = false,
    /** A fixed code for the log, where the reply must not say why. `talk_insert_met_row`: a fault of a talk create. */
    readonly logCode?: CallRefusalReason | "talk_insert_met_row" | NoConnectionWord) {
    super(code);
  }
}

export function parse<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) throw new HttpError(400, "invalid_request");
  return result.data;
}

export function param(request: FastifyRequest, name: string, schema: z.ZodType<string>): string {
  return parse(schema, (request.params as Record<string, unknown>)[name]);
}

export function requireSame(actual: string, expected: string): void {
  if (actual !== expected) throw new HttpError(400, "invalid_request");
}
