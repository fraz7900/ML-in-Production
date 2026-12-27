import {
  CallId,
  CallRequest,
  CallView as CallViewContract,
  FriendshipId,
  TalkCallView as TalkCallViewContract,
  TalkRequestAction,
  utcMillis,
  type Call,
  type CallAction,
  type TalkCallView,
} from "@yaarian/shared";

import type { ApiClient } from "../api/client";
import { PATHS } from "../api/endpoints";
import { ApiError, RetryAfterApiError, type ApiErrorCode } from "../api/errors";
import type { AppEnvironment } from "../config";
import { roomTokenLifetimeOk, roomTokenSchemaFor } from "./roomTokenPolicy";

/** Marked REST view negotiation (design: "Acceptance and ownership"; PR #77). Sent on EVERY call request. */
export const CALL_VIEW_HEADER = "Call-View";
export const CALL_VIEW_VERSION = "2";
const CALL_VIEW_HEADERS = { [CALL_VIEW_HEADER]: CALL_VIEW_VERSION } as const;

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

/**
 * The shared strict REST view (the marker is a boolean, and only on an accepted call), split into call and
 * marker. The client drops unknown keys from the transform's input before this checks it (D-260).
 */
const CallViewResponse = CallViewContract.transform(({ acceptedByThisSession, ...call }): CallView => ({ call, acceptedByThisSession }));

/** A practice call, split like `CallView`. */
export interface PracticeCallView {
  call: Omit<TalkCallView, "acceptedByThisSession">;
  acceptedByThisSession: boolean | undefined;
}

/**
 * A practice reply about what was asked for. Its own schema, never a union with the friend's view: unknown keys are
 * not dropped inside a plain union (D-260), and the kind is known before each request.
 */
const practiceCallResponse = (asked: (call: TalkCallView) => boolean) =>
  TalkCallViewContract.refine(asked).transform(({ acceptedByThisSession, ...call }): PracticeCallView => ({ call, acceptedByThisSession }));

/** The three requests in a practice call's life that answer with the call. Its room token is `CallApi.fetchRoomToken`. */
export interface PracticeCallApi {
  accept(requestId: string, signal?: AbortSignal): Promise<PracticeCallView>;
  get(callId: string, signal?: AbortSignal): Promise<PracticeCallView>;
  end(callId: string, signal?: AbortSignal): Promise<PracticeCallView>;
}

export function createPracticeCallApi(client: ApiClient): PracticeCallApi {
  const withSignal = (signal: AbortSignal | undefined) => (signal === undefined ? {} : { signal });

  return {
    accept: async (requestId, signal) => {
      const body = TalkRequestAction.parse({ requestId, action: "accept" });
      return await client.send({
        method: "POST",
        path: PATHS.talkRequestAction(body.requestId),
        body,
        response: practiceCallResponse((call) => call.requestId === body.requestId),
        headers: CALL_VIEW_HEADERS,
        ...withSignal(signal),
      });
    },
    get: async (callId, signal) => {
      const id = CallId.parse(callId);
      return await client.send({
        method: "GET",
        path: `/v1/calls/${id}`,
        response: practiceCallResponse((call) => call.id === id),
        headers: CALL_VIEW_HEADERS,
        ...withSignal(signal),
      });
    },
    end: async (callId, signal) => {
      const id = CallId.parse(callId);
      return await client.send({
        method: "POST",
        path: `/v1/calls/${id}/actions`,
        body: { callId: id, action: "end" },
        response: practiceCallResponse((call) => call.id === id),
        headers: CALL_VIEW_HEADERS,
        ...withSignal(signal),
      });
    },
  };
}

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
