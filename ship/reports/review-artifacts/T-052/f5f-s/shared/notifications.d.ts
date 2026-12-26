import { z } from "zod";
/**
 * Push payloads.
 *
 * iOS requires every VoIP (PushKit) push to be reported to CallKit as an incoming call, so VoIP push
 * is reserved for ONE thing: ringing a friend with mutual consent for a call that passed
 * `callRingEligibility`. Friend requests, consent changes and chat use ordinary push. The two payload
 * unions do not overlap, so a friend request cannot be sent as a VoIP push by construction.
 * Payloads hold ids and a friend's handle only; never message text, IP, device or location.
 */
export declare const StandardPushPayload: z.ZodDiscriminatedUnion<[z.ZodObject<{
    kind: z.ZodLiteral<"friend.request.received">;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"friend.request.accepted">;
    friendshipId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"consent.mutual">;
    friendshipId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"chat.message">;
    friendshipId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"call.missed">;
    friendshipId: z.ZodString;
}, z.core.$strict>, z.ZodObject<{
    kind: z.ZodLiteral<"talk.request.received">;
    requestId: z.ZodString;
}, z.core.$strict>], "kind">;
export type StandardPushPayload = z.infer<typeof StandardPushPayload>;
export declare const VoipPushPayload: z.ZodObject<{
    kind: z.ZodLiteral<"call.ringing">;
    callId: z.ZodString;
    friendshipId: z.ZodString;
    callerHandle: z.ZodString;
    ringExpiresAt: z.ZodISODateTime;
}, z.core.$strict>;
export type VoipPushPayload = z.infer<typeof VoipPushPayload>;
