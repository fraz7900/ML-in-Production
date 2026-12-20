import { Call, CallId, CallRequest, FriendshipId, utcMillis, type CallAction } from "@yaarian/shared";
import { z } from "zod";

import type { ApiClient } from "../api/client";
import { ApiError, RetryAfterApiError, type ApiErrorCode } from "../api/errors";
import type { AppEnvironment } from "../config";
import { roomTokenLifetimeOk, roomTokenSchemaFor } from "./roomTokenPolicy";

/** Marked REST view negotiation (design: "Acceptance and ownership"; PR #77). Sent on EVERY call request. */
export const CALL_VIEW_HEADER = "Call-View";
export const CALL_VIEW_VERSION = "2";
const CALL_VIEW_HEADERS = { [CALL_VIEW_HEADER]: CALL_VIEW_VERSION } as const;

const MARKER_KEY = "acceptedByThisSession";
const MAX_RETRY_AFTER_SECONDS = 3600;
const RETRY_AFTER_SECONDS = /^\d{1,4}$/;

export type CallActionName = CallAction["action"];

/**
 * A strict call plus the ownership marker of the marked view. `acceptedByThisSession` is undefined when the
 * backend sent no marker (a legacy reply: no ownership evidence), and boolean when it did.
 */
export interface CallView {
  call: Call;
  acceptedByThisSession: boolean | undefined;
}

function parseCallView(raw: unknown): CallView | null {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return null;
  const { [MARKER_KEY]: marker, ...rest } = raw as Record<string, unknown>;
  if (MARKER_KEY in raw && typeof marker !== "boolean") return null;
  const call = Call.safeParse(rest);
  if (!call.success) return null;
  if (!(MARKER_KEY in raw)) return { call: call.data, acceptedByThisSession: undefined };
  // PR #77: the marker exists only on an accepted call; on any other state it is a malformed reply.
  return call.data.state === "accepted" ? { call: call.data, acceptedByThisSession: marker as boolean } : null;
}

const CallViewResponse = z.unknown().transform((raw, ctx): CallView => {
  const view = parseCallView(raw);
  if (view !== null) return view;
  ctx.addIssue({ code: "custom", message: "invalid call view" });
  return z.NEVER;
});

export type RoomTokenErrorKind = "http" | "network" | "invalid_response" | "invalid_input" | "lifetime" | "policy";

/** The only error the room-token adapter throws: fixed codes, never a body, URL or JWT. */
export class RoomTokenError extends Error {
  readonly kind: RoomTokenErrorKind;
  readonly status: number;
  readonly code: ApiErrorCode | null;
  /** A valid `Retry-After` in whole seconds (0..3600), else null. Exposed only here, for 429 handling. */
  readonly retryAfterSeconds: number | null;

  constructor(kind: RoomTokenErrorKind, status = 0, code: ApiErrorCode | null = null, retryAfterSeconds: number | null = null) {
    super(kind);
    this.name = "RoomTokenError";
    this.kind = kind;
    this.status = status;
    this.code = code;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

export interface RoomToken {
  token: string;
  /** A canonical origin that passed the build's policy. The signaling adapter still decides whether it may carry the JWT. */
  serverUrl: string;
  expiresAtMs: number;
}

export interface CallApi {
  createCall(friendshipId: string, signal?: AbortSignal): Promise<CallView>;
  getCall(callId: string, signal?: AbortSignal): Promise<CallView>;
  act(callId: string, action: CallActionName, signal?: AbortSignal): Promise<CallView>;
  /** Bodyless `POST /v1/calls/:id/token`; throws `RoomTokenError`. */
  fetchRoomToken(callId: string, signal?: AbortSignal): Promise<RoomToken>;
}

export interface CallApiOptions {
  /** Null (unknown build environment) makes token acquisition fail closed before any request. */
  environment: AppEnvironment | null;
  now?: () => number;
}

function retryAfterSeconds(raw: string | null): number | null {
  if (raw === null || !RETRY_AFTER_SECONDS.test(raw)) return null;
  const seconds = Number(raw);
  return seconds <= MAX_RETRY_AFTER_SECONDS ? seconds : null;
}

function asTokenError(error: unknown): RoomTokenError {
  if (error instanceof RoomTokenError) return error;
  if (!(error instanceof ApiError)) return new RoomTokenError("network");
  if (error.code === "network") return new RoomTokenError("network");
  if (error.code === "invalid_response" && error.status < 400) return new RoomTokenError("invalid_response", error.status, error.code);
  return new RoomTokenError("http", error.status, error.code, retryAfterSeconds(error instanceof RetryAfterApiError ? error.retryAfter : null));
}

/**
 * The call REST adapter over the session-pinned `ApiClient`. Every request carries `Call-View: 2`, call ids are
 * validated before anything is sent, and only the token request can expose a `Retry-After` hint.
 */
export function createCallApi(client: ApiClient, options: CallApiOptions): CallApi {
  const now = options.now ?? Date.now;
  const callPath = (callId: string): string => `/v1/calls/${CallId.parse(callId)}`;
  const tokenPath = (callId: string): string => {
    if (!CallId.safeParse(callId).success) throw new RoomTokenError("invalid_input"); // local input: nothing was sent, no retry
    return `${callPath(callId)}/token`;
  };
  const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

  return {
    createCall: async (friendshipId, signal) =>
      await client.send({
        method: "POST",
        path: "/v1/calls",
        body: CallRequest.parse({ friendshipId: FriendshipId.parse(friendshipId) }),
        response: CallViewResponse,
        headers: CALL_VIEW_HEADERS,
        ...withSignal(signal),
      }),
    getCall: async (callId, signal) =>
      await client.send({ method: "GET", path: callPath(callId), response: CallViewResponse, headers: CALL_VIEW_HEADERS, ...withSignal(signal) }),
    act: async (callId, action, signal) =>
      await client.send({
        method: "POST",
        path: `${callPath(callId)}/actions`,
        body: { callId: CallId.parse(callId), action },
        response: CallViewResponse,
        headers: CALL_VIEW_HEADERS,
        ...withSignal(signal),
      }),
    fetchRoomToken: async (callId, signal) => {
      const schema = roomTokenSchemaFor(options.environment);
      if (schema === null) throw new RoomTokenError("policy");
      const path = tokenPath(callId);
      try {
        const reply = await client.send({
          method: "POST",
          path,
          response: schema,
          headers: CALL_VIEW_HEADERS,
          exposeRetryAfter: true,
          ...withSignal(signal),
        });
        const expiresAtMs = utcMillis(reply.expiresAt);
        if (!roomTokenLifetimeOk(expiresAtMs, now())) throw new RoomTokenError("lifetime");
        return { token: reply.token, serverUrl: reply.serverUrl, expiresAtMs };
      } catch (error) {
        throw asTokenError(error);
      }
    },
  };
}
