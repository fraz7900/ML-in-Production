import { z } from "zod";

import { AccountId, CallId, DisplayHandle, FriendshipId, opaqueId, UtcTimestamp, utcMillis } from "./common.js";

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
export const CALL_RING_TIMEOUT_SECONDS = 60;
/** Upper bound for any configured ring window; the Call schema rejects longer windows. */
export const MAX_CALL_RING_TIMEOUT_SECONDS = 120;
/**
 * Upper bound for a LiveKit room token's lifetime. PROJECT.md (LiveKit room-token exception, D-004) allows only
 * short-lived, single-call room tokens: TTL 1-60 s. `RoomParticipantClaims` rejects anything longer.
 */
export const ROOM_TOKEN_TTL_SECONDS = 60;

export const CallState = z.enum(["ringing", "accepted", "declined", "expired", "cancelled", "ended"]);
export type CallState = z.infer<typeof CallState>;

/** Deliberately generic so the other side cannot infer a block or a report from it. */
export const CallEndReason = z.enum(["hangup", "connection_lost", "ended"]);
export type CallEndReason = z.infer<typeof CallEndReason>;

export const CallRequest = z.strictObject({ friendshipId: FriendshipId });
export type CallRequest = z.infer<typeof CallRequest>;

/** accept/decline: callee while ringing. cancel: caller while ringing. end: either side once accepted. */
export const CallAction = z.strictObject({
  callId: CallId,
  action: z.enum(["accept", "decline", "cancel", "end"]),
});
export type CallAction = z.infer<typeof CallAction>;

const MS_PER_SECOND = 1000;

/** Fields shared by `Call` (delivery) and `CallView` (REST); one definition so the two cannot drift. */
const callFields = {
  id: CallId,
  friendshipId: FriendshipId,
  caller: AccountId,
  callee: AccountId,
  state: CallState,
  createdAt: UtcTimestamp,
  /** createdAt + the configured ring window; after this a ringing call becomes `expired`. */
  ringExpiresAt: UtcTimestamp,
};

const CALLER_CALLEE_MESSAGE = "caller and callee must differ";
const RING_WINDOW_MESSAGE = `ring window must be positive and at most ${MAX_CALL_RING_TIMEOUT_SECONDS} s (integer milliseconds)`;

function participantsDiffer(call: { caller: string; callee: string }): boolean {
  return call.caller !== call.callee;
}

function ringWindowIsValid(call: { createdAt: string; ringExpiresAt: string }): boolean {
  // Integer-millisecond comparison (UtcTimestamp has at most millisecond precision): exactly the max passes.
  const windowMs = utcMillis(call.ringExpiresAt) - utcMillis(call.createdAt);
  return windowMs > 0 && windowMs <= MAX_CALL_RING_TIMEOUT_SECONDS * MS_PER_SECOND;
}

export const Call = z
  .strictObject(callFields)
  .refine(participantsDiffer, CALLER_CALLEE_MESSAGE)
  .refine(ringWindowIsValid, RING_WINDOW_MESSAGE);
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
export const CallView = z
  .strictObject({ ...callFields, acceptedByThisSession: z.boolean().optional() })
  .refine(participantsDiffer, CALLER_CALLEE_MESSAGE)
  .refine(ringWindowIsValid, RING_WINDOW_MESSAGE)
  .refine(
    (call) => call.acceptedByThisSession === undefined || call.state === "accepted",
    "acceptedByThisSession is only valid on an accepted call",
  );
export type CallView = z.infer<typeof CallView>;

/**
 * Capability header a client sends to ask for the `CallView` shape. Old strict clients reject the extra
 * key, so the server adds the marker only for this exact value, independent of viewer or device.
 */
export const CALL_VIEW_HEADER = "Call-View";
export const CALL_VIEW_HEADER_VALUE = "2";

/** A call in the `ringing` state: the only shape a `call.ringing` event may carry. */
export const RingingCall = Call.refine((call) => call.state === "ringing", "call must be ringing");
export type RingingCall = z.infer<typeof RingingCall>;

/**
 * Delivery check before sending `call.ringing` or a VoIP push: only a call still `ringing` with
 * createdAt <= now < ringExpiresAt may ring. (Schemas cannot read the clock; the server passes `now`.)
 * Integer-millisecond comparison; UtcTimestamp has at most millisecond precision, so it is exact.
 */
export function ringIsLive(call: Pick<Call, "state" | "createdAt" | "ringExpiresAt">, now: Date): boolean {
  const t = now.getTime();
  return call.state === "ringing" && t >= utcMillis(call.createdAt) && t < utcMillis(call.ringExpiresAt);
}

export const RoomTokenRequest = z.strictObject({ callId: CallId });
export type RoomTokenRequest = z.infer<typeof RoomTokenRequest>;

/** A compact JWS (header.payload.signature), as minted by livekit-server-sdk. */
export const LiveKitJwt = z
  .string()
  .max(4096)
  .regex(/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/, "must be a compact JWT");
export type LiveKitJwt = z.infer<typeof LiveKitJwt>;

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const IP_LITERAL_HOST = /^(?:\d{1,3}(?:\.\d{1,3}){3}|\[[0-9a-f:.]+\])$/i;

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
export function canonicalLiveKitOrigin(raw: string, options: LiveKitUrlOptions): { origin: string } | { error: string } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return { error: "must be a valid URL" };
  }
  if (raw !== url.origin && raw !== `${url.origin}/`) {
    return { error: "must be a bare origin: no credentials, path, query, fragment or encoding" };
  }
  const loopback = LOOPBACK_HOSTS.has(url.hostname);
  if (options.allowLocalDev && loopback && (url.protocol === "ws:" || url.protocol === "wss:")) {
    return { origin: url.origin };
  }
  if (url.protocol !== "wss:") return { error: "must use wss://" };
  if (IP_LITERAL_HOST.test(url.hostname)) return { error: "must use a DNS hostname, not an IP" };
  const hostError = productionHostnameError(url.hostname);
  if (hostError !== null) return { error: hostError };
  return { origin: url.origin };
}

/** One DNS label: 1-63 letters, digits or hyphens (LDH), not starting or ending with a hyphen. */
const DNS_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const MAX_HOSTNAME_LENGTH = 253;

/**
 * Production hostname rules (the URL parser has already lowercased it and converted IDNs to punycode):
 * no trailing root dot, no empty labels, every label LDH, at least two labels, an alphabetic TLD, and
 * nothing in the `localhost` namespace (`localhost`, `*.localhost`).
 */
function productionHostnameError(hostname: string): string | null {
  if (hostname.length === 0 || hostname.length > MAX_HOSTNAME_LENGTH) return "must have a valid hostname";
  if (hostname.endsWith(".")) return "hostname must not end with a dot";
  const labels = hostname.split(".");
  if (labels.some((label) => !DNS_LABEL.test(label))) return "hostname labels must be non-empty LDH labels";
  if (labels.length < 2) return "hostname must be a fully qualified domain name";
  if (!/^[a-z]+$|^xn--[a-z0-9-]+$/.test(labels[labels.length - 1]!)) return "hostname must end in a valid TLD";
  if (labels[labels.length - 1] === "localhost") return "localhost hostnames are not allowed in production";
  return null;
}

/** Schema that validates a LiveKit server URL and outputs ONLY its canonical origin. */
export function liveKitServerUrlSchema(options: LiveKitUrlOptions) {
  return z
    .string()
    .max(2048)
    .transform((raw, ctx) => {
      const result = canonicalLiveKitOrigin(raw, options);
      if ("error" in result) {
        ctx.addIssue({ code: "custom", message: result.error });
        return z.NEVER;
      }
      return result.origin;
    });
}

/** Production LiveKit server URL: `wss://` + DNS hostname, canonical origin only. */
export const LiveKitServerUrl = liveKitServerUrlSchema({ allowLocalDev: false });
export type LiveKitServerUrl = z.infer<typeof LiveKitServerUrl>;

/**
 * Room token response schema. The response carries ONLY the JWT, the canonical server origin and the
 * token expiry: no identity metadata. Dev builds pass `{ allowLocalDev: true }` for the compose stack.
 */
export function roomTokenResponseSchema(options: LiveKitUrlOptions) {
  return z.strictObject({
    token: LiveKitJwt,
    serverUrl: liveKitServerUrlSchema(options),
    expiresAt: UtcTimestamp,
  });
}

/** Production room token response (see roomTokenResponseSchema). */
export const RoomTokenResponse = roomTokenResponseSchema({ allowLocalDev: false });
export type RoomTokenResponse = z.infer<typeof RoomTokenResponse>;

/** Opaque LiveKit participant identity, fresh per call; never the account id, install id or a device. */
export const CallParticipantIdentity = opaqueId("cp");
export type CallParticipantIdentity = z.infer<typeof CallParticipantIdentity>;

/**
 * Everything the backend may put into a LiveKit access token. Build it with this schema before minting:
 * room = the call id, identity = a fresh per-call opaque id, name = the friend-visible handle. Strict:
 * no metadata, attributes or any other field, so no IP, device or location can ride along.
 */
export const RoomParticipantClaims = z.strictObject({
  room: CallId,
  identity: CallParticipantIdentity,
  name: DisplayHandle,
  canPublishAudio: z.literal(true),
  canPublishVideo: z.literal(false),
  canPublishData: z.literal(false),
  ttlSeconds: z.int().min(1).max(ROOM_TOKEN_TTL_SECONDS),
});
export type RoomParticipantClaims = z.infer<typeof RoomParticipantClaims>;

/** Facts both eligibility checks need; the backend computes them fresh from its own state. */
const RelationshipFacts = {
  areFriends: z.boolean(),
  mutualConsent: z.boolean(),
  /** Either account has blocked the other. */
  blockedEitherWay: z.boolean(),
  callerDeclaredAdult: z.boolean(),
  calleeDeclaredAdult: z.boolean(),
  /** Either account is suspended or banned. */
  eitherSuspended: z.boolean(),
  /** The friendship has reached warm-up (consent.ts `friendshipWarmedUp`, persisted by the server). */
  warmedUp: z.boolean(),
};

export const CallIneligibleReason = z.enum([
  "not_participant",
  "not_friends",
  "blocked",
  "suspended",
  "not_adult",
  /** Also the error code for refusing `PUT .../call-consent {enabled: true}` before warm-up. */
  "not_warmed_up",
  "no_mutual_consent",
  "receiving_off",
  "quiet_hours",
  "not_accepted",
  "ring_expired",
]);
export type CallIneligibleReason = z.infer<typeof CallIneligibleReason>;

export type Eligibility = { eligible: true } | { eligible: false; reason: CallIneligibleReason };

type RelationshipFactValues = { [K in keyof typeof RelationshipFacts]: boolean };

function relationshipIneligibility(facts: RelationshipFactValues): CallIneligibleReason | null {
  if (!facts.areFriends) return "not_friends";
  if (facts.blockedEitherWay) return "blocked";
  if (facts.eitherSuspended) return "suspended";
  if (!facts.callerDeclaredAdult || !facts.calleeDeclaredAdult) return "not_adult";
  if (!facts.warmedUp) return "not_warmed_up";
  if (!facts.mutualConsent) return "no_mutual_consent";
  return null;
}

export const CallRingFacts = z.strictObject({
  ...RelationshipFacts,
  calleeReceivesCalls: z.boolean(),
  calleeInQuietHours: z.boolean(),
});
export type CallRingFacts = z.infer<typeof CallRingFacts>;

/** May the caller ring this friend right now? (Also gates the VoIP push, see notifications.ts.) */
export function callRingEligibility(input: CallRingFacts): Eligibility {
  const facts = CallRingFacts.parse(input);
  const reason =
    relationshipIneligibility(facts) ??
    (!facts.calleeReceivesCalls ? "receiving_off" : facts.calleeInQuietHours ? "quiet_hours" : null);
  return reason === null ? { eligible: true } : { eligible: false, reason };
}

export const RoomTokenFacts = z.strictObject({
  ...RelationshipFacts,
  /** The requesting account is the call's caller or callee. */
  requesterIsParticipant: z.boolean(),
  callState: CallState,
});
export type RoomTokenFacts = z.infer<typeof RoomTokenFacts>;

/**
 * May the server mint a LiveKit token for this request? Only for a participant of an ACCEPTED call
 * between warmed-up friends who are not blocked, not suspended, both declared 18+ and still mutually
 * consenting.
 * Every check is re-evaluated at mint time (consent or a block may have changed since the ring).
 */
export function roomTokenEligibility(input: RoomTokenFacts): Eligibility {
  const facts = RoomTokenFacts.parse(input);
  if (!facts.requesterIsParticipant) return { eligible: false, reason: "not_participant" };
  const reason = relationshipIneligibility(facts);
  if (reason !== null) return { eligible: false, reason };
  if (facts.callState === "expired") return { eligible: false, reason: "ring_expired" };
  if (facts.callState !== "accepted") return { eligible: false, reason: "not_accepted" };
  return { eligible: true };
}
