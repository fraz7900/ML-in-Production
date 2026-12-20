import { z } from "zod";

import { CallEndReason, RingingCall } from "./calls.js";
import { ChatMessage } from "./chat.js";
import { AccountId, CallId, EventId } from "./common.js";
import { CallConsentState, CallSettingsState } from "./consent.js";
import { FriendRequest } from "./friends.js";

/**
 * Server -> client events over the authenticated WebSocket `GET /v1/events` (session token in the
 * `Sec-WebSocket-Protocol` header, never in the URL). Clients act through the REST contracts; the
 * socket only pushes state changes. There are deliberately no queue or match events.
 *
 * Every frame: `v` (protocol version; any other value fails to parse and the client must reconnect
 * after updating), `type` (discriminator) and `eventId`.
 *
 * Delivery rules the server must follow:
 * - friend.request.received: to the recipient; friend.request.updated: to both sides.
 * - consent.updated: always to the toggling account's own sessions; to the friend ONLY when the change
 *   makes consent mutual. Revoking is silent for the friend. When a friendship first becomes warmed up,
 *   each side gets its own projected state (`warmedUp: true`, its own `mine`, `mutual: false`).
 * - call_settings.updated: to the account's own sessions only, and only when its settings revision went up (T-028).
 * - call.*: to both participants, except call.ringing which goes to the callee only.
 * - block.applied: to the blocker's sessions only; the blocked side is never told.
 */

export const SIGNALING_PROTOCOL_VERSION = 1 as const;

const envelope = {
  v: z.literal(SIGNALING_PROTOCOL_VERSION),
  eventId: EventId,
};

export const SignalingErrorCode = z.enum([
  "unsupported_version",
  "unauthorized",
  "rate_limited",
  "not_eligible",
  "internal",
]);
export type SignalingErrorCode = z.infer<typeof SignalingErrorCode>;

const callEvent = <T extends string>(type: T) =>
  z.strictObject({ ...envelope, type: z.literal(type), callId: CallId });

export const ServerEvent = z.discriminatedUnion("type", [
  z.strictObject({ ...envelope, type: z.literal("friend.request.received"), request: FriendRequest }),
  z.strictObject({ ...envelope, type: z.literal("friend.request.updated"), request: FriendRequest }),
  z.strictObject({ ...envelope, type: z.literal("chat.message"), message: ChatMessage }),
  z.strictObject({ ...envelope, type: z.literal("consent.updated"), state: CallConsentState }),
  z.strictObject({ ...envelope, type: z.literal("call_settings.updated"), settings: CallSettingsState }),
  z.strictObject({ ...envelope, type: z.literal("call.ringing"), call: RingingCall }),
  callEvent("call.accepted"),
  callEvent("call.declined"),
  callEvent("call.expired"),
  callEvent("call.cancelled"),
  z.strictObject({ ...envelope, type: z.literal("call.ended"), callId: CallId, reason: CallEndReason }),
  z.strictObject({ ...envelope, type: z.literal("block.applied"), accountId: AccountId }),
  z.strictObject({
    ...envelope,
    type: z.literal("error"),
    /** Machine-readable only: there is no free-text field, so no user data can ride along. */
    code: SignalingErrorCode,
    refEventId: EventId.optional(),
  }),
]);
export type ServerEvent = z.infer<typeof ServerEvent>;

/** Every event `type` on the wire, for exhaustiveness tests. */
export const SERVER_EVENT_TYPES = [
  "friend.request.received",
  "friend.request.updated",
  "chat.message",
  "consent.updated",
  "call_settings.updated",
  "call.ringing",
  "call.accepted",
  "call.declined",
  "call.expired",
  "call.cancelled",
  "call.ended",
  "block.applied",
  "error",
] as const;
export type ServerEventType = (typeof SERVER_EVENT_TYPES)[number];
