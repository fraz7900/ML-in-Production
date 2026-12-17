import { z } from "zod";

import { CallId, DisplayHandle, FriendshipId, UtcTimestamp } from "./common.js";

/**
 * Push payloads.
 *
 * iOS requires every VoIP (PushKit) push to be reported to CallKit as an incoming call, so VoIP push
 * is reserved for ONE thing: ringing a friend with mutual consent for a call that passed
 * `callRingEligibility`. Friend requests, consent changes and chat use ordinary push. The two payload
 * unions do not overlap, so a friend request cannot be sent as a VoIP push by construction.
 * Payloads hold ids and a friend's handle only; never message text, IP, device or location.
 */

export const StandardPushPayload = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("friend.request.received") }),
  z.strictObject({ kind: z.literal("friend.request.accepted"), friendshipId: FriendshipId }),
  z.strictObject({ kind: z.literal("consent.mutual"), friendshipId: FriendshipId }),
  z.strictObject({ kind: z.literal("chat.message"), friendshipId: FriendshipId }),
  z.strictObject({ kind: z.literal("call.missed"), friendshipId: FriendshipId }),
]);
export type StandardPushPayload = z.infer<typeof StandardPushPayload>;

export const VoipPushPayload = z.strictObject({
  kind: z.literal("call.ringing"),
  callId: CallId,
  friendshipId: FriendshipId,
  callerHandle: DisplayHandle,
  ringExpiresAt: UtcTimestamp,
});
export type VoipPushPayload = z.infer<typeof VoipPushPayload>;
