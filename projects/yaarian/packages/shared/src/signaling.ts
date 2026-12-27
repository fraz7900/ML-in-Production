import { z } from "zod";

import { CallEndReason, RingingCall } from "./calls.js";
import { ChatMessage } from "./chat.js";
import { AccountId, CallId, EventId } from "./common.js";
import { CallConsentOffer, CallConsentState, CallSettingsState } from "./consent.js";
import { OrderedConsentOffer } from "./consent-ordered.js";
import { FriendRequest } from "./friends.js";
import { TalkRequest } from "./talk.js";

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
 * - talk.request.received: to the recipient, and never for a request that is stored but not shown to them.
 * - talk.request.updated: to both sides, but never to the recipient of a request that was not shown to them, and not to an
 *   account that has just been closed.
 * - consent.updated: always to the toggling account's own sessions; to the friend ONLY when the change
 *   makes consent mutual. Revoking is silent for the friend. When a friendship first becomes warmed up,
 *   each side gets its own projection (`warmedUp: true`, its own `mine`, `mutual: false`).
 *   v1 carries the state and v2 carries the recipient's offer. Confirmations are REST replies only.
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

const consentEvent = z.strictObject({ ...envelope, type: z.literal("consent.updated"), state: CallConsentState });

export const ServerEvent = z.discriminatedUnion("type", [
  z.strictObject({ ...envelope, type: z.literal("friend.request.received"), request: FriendRequest }),
  z.strictObject({ ...envelope, type: z.literal("friend.request.updated"), request: FriendRequest }),
  z.strictObject({ ...envelope, type: z.literal("talk.request.received"), request: TalkRequest }),
  z.strictObject({ ...envelope, type: z.literal("talk.request.updated"), request: TalkRequest }),
  z.strictObject({ ...envelope, type: z.literal("chat.message"), message: ChatMessage }),
  consentEvent,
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
  "talk.request.received",
  "talk.request.updated",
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

/** Select `yaarian.v2` on `/v1/events` to receive consent offers. */
export const SIGNALING_PROTOCOL_VERSION_V2 = 2 as const;

const v2 = z.literal(SIGNALING_PROTOCOL_VERSION_V2);
const nonConsentEventsV2 = ServerEvent.options
  .filter((event): event is Exclude<typeof event, typeof consentEvent> => event !== consentEvent)
  .map((event) => event.extend({ v: v2 }));

export const ServerEventV2 = z.discriminatedUnion("type", [
  z.strictObject({ v: v2, eventId: EventId, type: z.literal("consent.updated"), offer: CallConsentOffer }),
  ...nonConsentEventsV2,
]);
export type ServerEventV2 = z.infer<typeof ServerEventV2>;

/**
 * Select `yaarian.v3` on `/v1/events` to receive ordered consent offers (T-030, design #106 W2). It mirrors v2 with
 * `v: 3`, and `consent.updated` carries only the ordered offer. Offers are stamped with the recipient's own counters.
 */
export const SIGNALING_PROTOCOL_VERSION_V3 = 3 as const;

const v3 = z.literal(SIGNALING_PROTOCOL_VERSION_V3);
const nonConsentEventsV3 = ServerEvent.options
  .filter((event): event is Exclude<typeof event, typeof consentEvent> => event !== consentEvent)
  .map((event) => event.extend({ v: v3 }));

export const ServerEventV3 = z.discriminatedUnion("type", [
  z.strictObject({ v: v3, eventId: EventId, type: z.literal("consent.updated"), offer: OrderedConsentOffer }),
  ...nonConsentEventsV3,
]);
export type ServerEventV3 = z.infer<typeof ServerEventV3>;
