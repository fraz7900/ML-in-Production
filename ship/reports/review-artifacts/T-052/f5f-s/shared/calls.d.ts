import { z } from "zod";
/**
 * Consent-gated 1-on-1 voice calls.
 *
 * `POST /v1/calls` {friendshipId} rings the friend (only if `callRingEligibility` passes). The callee
 * must accept within the configured ring window (default CALL_RING_TIMEOUT_SECONDS) or the call expires; either side may decline/cancel.
 * Only then may a participant ask `POST /v1/calls/:callId/token` for a LiveKit token, which the server
 * issues only if `roomTokenEligibility` passes. All media flows through the LiveKit SFU (server-routed);
 * peers never connect directly, so neither learns the other's IP address.
 */
/**
 * Default ring window (Amendment 2: 60 s, was 30 s). The server reads env `CALL_RING_TIMEOUT_SECONDS`
 * (1..MAX_CALL_RING_TIMEOUT_SECONDS) and stamps it into each call's `ringExpiresAt`; clients count down
 * to `ringExpiresAt`, never to this constant.
 */
export declare const CALL_RING_TIMEOUT_SECONDS = 60;
/** Upper bound for any configured ring window; the Call schema rejects longer windows. */
export declare const MAX_CALL_RING_TIMEOUT_SECONDS = 120;
/**
 * Upper bound for a LiveKit room token's lifetime. PROJECT.md (LiveKit room-token exception, D-004) allows only
 * short-lived, single-call room tokens: TTL 1-60 s. `RoomParticipantClaims` rejects anything longer.
 */
export declare const ROOM_TOKEN_TTL_SECONDS = 60;
export declare const CallState: z.ZodEnum<{
    ringing: "ringing";
    accepted: "accepted";
    declined: "declined";
    expired: "expired";
    cancelled: "cancelled";
    ended: "ended";
}>;
export type CallState = z.infer<typeof CallState>;
/** Deliberately generic so the other side cannot infer a block or a report from it. */
export declare const CallEndReason: z.ZodEnum<{
    ended: "ended";
    hangup: "hangup";
    connection_lost: "connection_lost";
}>;
export type CallEndReason = z.infer<typeof CallEndReason>;
export declare const CallRequest: z.ZodObject<{
    friendshipId: z.ZodString;
}, z.core.$strict>;
export type CallRequest = z.infer<typeof CallRequest>;
/** accept/decline: callee while ringing. cancel: caller while ringing. end: either side once accepted. */
export declare const CallAction: z.ZodObject<{
    callId: z.ZodString;
    action: z.ZodEnum<{
        accept: "accept";
        decline: "decline";
        cancel: "cancel";
        end: "end";
    }>;
}, z.core.$strict>;
export type CallAction = z.infer<typeof CallAction>;
export declare const Call: z.ZodObject<{
    id: z.ZodString;
    friendshipId: z.ZodString;
    caller: z.ZodString;
    callee: z.ZodString;
    state: z.ZodEnum<{
        ringing: "ringing";
        accepted: "accepted";
        declined: "declined";
        expired: "expired";
        cancelled: "cancelled";
        ended: "ended";
    }>;
    createdAt: z.ZodISODateTime;
    ringExpiresAt: z.ZodISODateTime;
}, z.core.$strict>;
export type Call = z.infer<typeof Call>;
/**
 * T-014 Contract A (D-112; accept-marker-design.md Part A; expand step). REST-only call view: a `Call` plus
 * `acceptedByThisSession`, the one bit that tells a callee whether THIS login session won the accept.
 *
 * - Present only on an `accepted` call (any other state with the key, even `false`, is rejected). Optional
 *   during expansion; a later tighten step makes it required on accepted replies.
 * - A plain boolean, never coerced. It is never an identifier or a hash, and never a key such as
 *   `sessionId`: the schema is strict. Only the server computes it, for the authenticated viewer.
 * - Used only for REST replies (call creation, `GET /v1/calls/:callId`, `POST /v1/calls/:callId/actions`).
 *   `Call` and `RingingCall` (events, pushes) never carry it, and `CallAction` never accepts it.
 */
export declare const CallView: z.ZodObject<{
    acceptedByThisSession: z.ZodOptional<z.ZodBoolean>;
    id: z.ZodString;
    friendshipId: z.ZodString;
    caller: z.ZodString;
    callee: z.ZodString;
    state: z.ZodEnum<{
        ringing: "ringing";
        accepted: "accepted";
        declined: "declined";
        expired: "expired";
        cancelled: "cancelled";
        ended: "ended";
    }>;
    createdAt: z.ZodISODateTime;
    ringExpiresAt: z.ZodISODateTime;
}, z.core.$strict>;
export type CallView = z.infer<typeof CallView>;
/**
 * Capability header a client sends to ask for the `CallView` shape. Old strict clients reject the extra
 * key, so the server adds the marker only for this exact value, independent of viewer or device.
 */
export declare const CALL_VIEW_HEADER = "Call-View";
export declare const CALL_VIEW_HEADER_VALUE = "2";
/** A call in the `ringing` state: the only shape a `call.ringing` event may carry. */
export declare const RingingCall: z.ZodObject<{
    id: z.ZodString;
    friendshipId: z.ZodString;
    caller: z.ZodString;
    callee: z.ZodString;
    state: z.ZodEnum<{
        ringing: "ringing";
        accepted: "accepted";
        declined: "declined";
        expired: "expired";
        cancelled: "cancelled";
        ended: "ended";
    }>;
    createdAt: z.ZodISODateTime;
    ringExpiresAt: z.ZodISODateTime;
}, z.core.$strict>;
export type RingingCall = z.infer<typeof RingingCall>;
/**
 * Delivery check before sending `call.ringing` or a VoIP push: only a call still `ringing` with
 * createdAt <= now < ringExpiresAt may ring. (Schemas cannot read the clock; the server passes `now`.)
 * Integer-millisecond comparison; UtcTimestamp has at most millisecond precision, so it is exact.
 */
export declare function ringIsLive(call: Pick<Call, "state" | "createdAt" | "ringExpiresAt">, now: Date): boolean;
export declare const RoomTokenRequest: z.ZodObject<{
    callId: z.ZodString;
}, z.core.$strict>;
export type RoomTokenRequest = z.infer<typeof RoomTokenRequest>;
/** A compact JWS (header.payload.signature), as minted by livekit-server-sdk. */
export declare const LiveKitJwt: z.ZodString;
export type LiveKitJwt = z.infer<typeof LiveKitJwt>;
export interface LiveKitUrlOptions {
    /**
     * Local development only (infra/docker-compose.yml): additionally allow `ws://` and `wss://` on a
     * loopback host (`localhost`, `127.0.0.1`, `[::1]`). Production builds must leave this false.
     */
    allowLocalDev: boolean;
}
/**
 * Parses `raw` ONCE and returns its canonical origin (`scheme://host[:port]`), or an error message.
 * The raw string must already BE that origin (an optional trailing `/` is the only difference
 * allowed), so dot-segments, percent-encoding, credentials, paths, queries and fragments are rejected
 * before normalisation can hide them. Production requires `wss:` and a DNS hostname (no IP literal,
 * no loopback name).
 */
export declare function canonicalLiveKitOrigin(raw: string, options: LiveKitUrlOptions): {
    origin: string;
} | {
    error: string;
};
/** Schema that validates a LiveKit server URL and outputs ONLY its canonical origin. */
export declare function liveKitServerUrlSchema(options: LiveKitUrlOptions): z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
/** Production LiveKit server URL: `wss://` + DNS hostname, canonical origin only. */
export declare const LiveKitServerUrl: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
export type LiveKitServerUrl = z.infer<typeof LiveKitServerUrl>;
/**
 * Room token response schema. The response carries ONLY the JWT, the canonical server origin and the
 * token expiry: no identity metadata. Dev builds pass `{ allowLocalDev: true }` for the compose stack.
 */
export declare function roomTokenResponseSchema(options: LiveKitUrlOptions): z.ZodObject<{
    token: z.ZodString;
    serverUrl: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    expiresAt: z.ZodISODateTime;
}, z.core.$strict>;
/** Production room token response (see roomTokenResponseSchema). */
export declare const RoomTokenResponse: z.ZodObject<{
    token: z.ZodString;
    serverUrl: z.ZodPipe<z.ZodString, z.ZodTransform<string, string>>;
    expiresAt: z.ZodISODateTime;
}, z.core.$strict>;
export type RoomTokenResponse = z.infer<typeof RoomTokenResponse>;
/** Opaque LiveKit participant identity, fresh per call; never the account id, install id or a device. */
export declare const CallParticipantIdentity: z.ZodString;
export type CallParticipantIdentity = z.infer<typeof CallParticipantIdentity>;
/**
 * Everything the backend may put into a LiveKit access token. Build it with this schema before minting:
 * room = the call id, identity = a fresh per-call opaque id, name = the friend-visible handle. Strict:
 * no metadata, attributes or any other field, so no IP, device or location can ride along.
 */
export declare const RoomParticipantClaims: z.ZodObject<{
    room: z.ZodString;
    identity: z.ZodString;
    name: z.ZodString;
    canPublishAudio: z.ZodLiteral<true>;
    canPublishVideo: z.ZodLiteral<false>;
    canPublishData: z.ZodLiteral<false>;
    ttlSeconds: z.ZodInt;
}, z.core.$strict>;
export type RoomParticipantClaims = z.infer<typeof RoomParticipantClaims>;
export declare const CallIneligibleReason: z.ZodEnum<{
    suspended: "suspended";
    not_participant: "not_participant";
    not_friends: "not_friends";
    blocked: "blocked";
    not_adult: "not_adult";
    not_warmed_up: "not_warmed_up";
    no_mutual_consent: "no_mutual_consent";
    receiving_off: "receiving_off";
    quiet_hours: "quiet_hours";
    not_accepted: "not_accepted";
    ring_expired: "ring_expired";
}>;
export type CallIneligibleReason = z.infer<typeof CallIneligibleReason>;
export type Eligibility = {
    eligible: true;
} | {
    eligible: false;
    reason: CallIneligibleReason;
};
export declare const CallRingFacts: z.ZodObject<{
    calleeReceivesCalls: z.ZodBoolean;
    calleeInQuietHours: z.ZodBoolean;
    areFriends: z.ZodBoolean;
    mutualConsent: z.ZodBoolean;
    blockedEitherWay: z.ZodBoolean;
    callerDeclaredAdult: z.ZodBoolean;
    calleeDeclaredAdult: z.ZodBoolean;
    eitherSuspended: z.ZodBoolean;
    warmedUp: z.ZodBoolean;
}, z.core.$strict>;
export type CallRingFacts = z.infer<typeof CallRingFacts>;
/** May the caller ring this friend right now? (Also gates the VoIP push, see notifications.ts.) */
export declare function callRingEligibility(input: CallRingFacts): Eligibility;
export declare const RoomTokenFacts: z.ZodObject<{
    requesterIsParticipant: z.ZodBoolean;
    callState: z.ZodEnum<{
        ringing: "ringing";
        accepted: "accepted";
        declined: "declined";
        expired: "expired";
        cancelled: "cancelled";
        ended: "ended";
    }>;
    areFriends: z.ZodBoolean;
    mutualConsent: z.ZodBoolean;
    blockedEitherWay: z.ZodBoolean;
    callerDeclaredAdult: z.ZodBoolean;
    calleeDeclaredAdult: z.ZodBoolean;
    eitherSuspended: z.ZodBoolean;
    warmedUp: z.ZodBoolean;
}, z.core.$strict>;
export type RoomTokenFacts = z.infer<typeof RoomTokenFacts>;
/**
 * May the server mint a LiveKit token for this request? Only for a participant of an ACCEPTED call
 * between warmed-up friends who are not blocked, not suspended, both declared 18+ and still mutually
 * consenting.
 * Every check is re-evaluated at mint time (consent or a block may have changed since the ring).
 */
export declare function roomTokenEligibility(input: RoomTokenFacts): Eligibility;
