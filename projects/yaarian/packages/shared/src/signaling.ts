import { z } from "zod";

import { DisplayHandle, EventId, MatchId, RoomId, UtcTimestamp } from "./common.js";

/**
 * WebSocket signaling protocol: `GET /v1/signaling` (upgraded; the session token goes in the
 * `Sec-WebSocket-Protocol` header, never in the URL).
 *
 * Every frame is one JSON object with:
 * - `v`: protocol version. A frame with any other version fails to parse; the server answers
 *   with `error` code `unsupported_version` and closes the socket.
 * - `type`: the discriminator.
 * - `eventId`: random id chosen by the sender, echoed as `refEventId` in a resulting error.
 *
 * Client and server send different shapes for some types (e.g. `match.accepted`), so there is
 * one discriminated union per direction. Each side parses only the other side's union.
 *
 * Flow: queue.join -> match.found -> (both) match.accepted -> match.accepted{roomId}
 *       -> client fetches a room token (rooms.ts) -> call -> call.ended.
 * A decline or an accept timeout yields match.declined to both sides; they stay queued.
 */

export const SIGNALING_PROTOCOL_VERSION = 1 as const;

const envelope = {
  v: z.literal(SIGNALING_PROTOCOL_VERSION),
  eventId: EventId,
};

export const CallEndReason = z.enum(["hangup", "peer_left", "timeout", "reported", "error"]);
export type CallEndReason = z.infer<typeof CallEndReason>;

export const MatchDeclineReason = z.enum(["declined", "timeout", "peer_left"]);
export type MatchDeclineReason = z.infer<typeof MatchDeclineReason>;

export const SignalingErrorCode = z.enum([
  "unsupported_version",
  "invalid_event",
  "unauthorized",
  "rate_limited",
  "not_in_queue",
  "already_queued",
  "match_not_found",
  "match_expired",
  "internal",
]);
export type SignalingErrorCode = z.infer<typeof SignalingErrorCode>;

// ---- client -> server ------------------------------------------------------------------------

export const ClientQueueJoin = z.strictObject({ ...envelope, type: z.literal("queue.join") });
export const ClientQueueLeave = z.strictObject({ ...envelope, type: z.literal("queue.leave") });
export const ClientMatchAccepted = z.strictObject({
  ...envelope,
  type: z.literal("match.accepted"),
  matchId: MatchId,
});
export const ClientMatchDeclined = z.strictObject({
  ...envelope,
  type: z.literal("match.declined"),
  matchId: MatchId,
});
export const ClientCallEnded = z.strictObject({
  ...envelope,
  type: z.literal("call.ended"),
  roomId: RoomId,
  reason: CallEndReason,
});

export const ClientSignalingEvent = z.discriminatedUnion("type", [
  ClientQueueJoin,
  ClientQueueLeave,
  ClientMatchAccepted,
  ClientMatchDeclined,
  ClientCallEnded,
]);
export type ClientSignalingEvent = z.infer<typeof ClientSignalingEvent>;

// ---- server -> client ------------------------------------------------------------------------

export const ServerMatchFound = z.strictObject({
  ...envelope,
  type: z.literal("match.found"),
  matchId: MatchId,
  /** The peer's random display handle; nothing else about the peer is ever sent. */
  peerHandle: DisplayHandle,
  /** Both sides must accept before this time or the match is declined with `timeout`. */
  acceptBy: UtcTimestamp,
});
export const ServerMatchAccepted = z.strictObject({
  ...envelope,
  type: z.literal("match.accepted"),
  matchId: MatchId,
  /** Sent only once BOTH sides accepted; use it in a RoomTokenRequest. */
  roomId: RoomId,
});
export const ServerMatchDeclined = z.strictObject({
  ...envelope,
  type: z.literal("match.declined"),
  matchId: MatchId,
  reason: MatchDeclineReason,
});
export const ServerCallEnded = z.strictObject({
  ...envelope,
  type: z.literal("call.ended"),
  roomId: RoomId,
  reason: CallEndReason,
});
export const ServerError = z.strictObject({
  ...envelope,
  type: z.literal("error"),
  code: SignalingErrorCode,
  /** Short human-readable text; never contains user data. */
  message: z.string().max(200),
  refEventId: EventId.optional(),
});

export const ServerSignalingEvent = z.discriminatedUnion("type", [
  ServerMatchFound,
  ServerMatchAccepted,
  ServerMatchDeclined,
  ServerCallEnded,
  ServerError,
]);
export type ServerSignalingEvent = z.infer<typeof ServerSignalingEvent>;

/** Every `type` value used on the wire, for exhaustiveness checks in tests. */
export const SIGNALING_EVENT_TYPES = [
  "queue.join",
  "queue.leave",
  "match.found",
  "match.accepted",
  "match.declined",
  "call.ended",
  "error",
] as const;
export type SignalingEventType = (typeof SIGNALING_EVENT_TYPES)[number];
