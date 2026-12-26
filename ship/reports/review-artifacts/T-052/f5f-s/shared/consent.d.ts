import { z } from "zod";
import { FriendshipId } from "./common.js";
/** A resource revision: a positive safe integer that never decreases for one viewer and one resource. */
export declare const ResourceRevision: z.ZodInt;
export type ResourceRevision = z.infer<typeof ResourceRevision>;
export declare const CallConsentUpdate: z.ZodObject<{
    friendshipId: z.ZodString;
    enabled: z.ZodBoolean;
}, z.core.$strict>;
export type CallConsentUpdate = z.infer<typeof CallConsentUpdate>;
/**
 * Private, mutual call consent projection for legacy v1 replies and `consent.updated.state`.
 *
 * Each side toggles "calls with this friend" independently. A user only ever sees their own toggle
 * (`mine`) and whether BOTH are on (`mutual`). The friend's own toggle is never sent while it is not
 * mutual, so turning consent off is silent: the friend gets no event and simply sees `mutual: false`
 * on the next read. Always build the client view with `projectConsentState`.
 *
 * Warm-up (Amendment 2, consent ladder: Friends (text) -> Warmed up -> Call-enabled): call consent can
 * only be turned on once the friendship is warmed up (see `friendshipWarmedUp`). Before that the server
 * refuses `enabled: true` with the error code `not_warmed_up` (CallIneligibleReason) and the client shows
 * the toggle disabled. `warmedUp` is a fact about the friendship that both sides can already infer from
 * their shared chat; it never carries either side's toggle or message count. Warm-up is monotonic: the
 * server records the moment it is reached and never reverts it (e.g. if messages are later deleted).
 *
 * The optional `revision` is retained for compatibility. Under D-106, legacy v1 producers send
 * unnumbered projections. A successful v2 confirmation assigns a revision per viewer and friendship,
 * shared across that viewer's sessions. Block and unfriend retire the friendship and its revision.
 */
export declare const CallConsentState: z.ZodObject<{
    friendshipId: z.ZodString;
    mine: z.ZodBoolean;
    mutual: z.ZodBoolean;
    warmedUp: z.ZodBoolean;
    revision: z.ZodOptional<z.ZodInt>;
}, z.core.$strict>;
export type CallConsentState = z.infer<typeof CallConsentState>;
/**
 * Builds the viewer's consent projection while keeping the friend's raw toggle private.
 * For a v2 offer, omit the revision and add the receipt to the resulting unnumbered projection.
 */
export declare function projectConsentState(friendshipId: FriendshipId, viewerEnabled: boolean, friendEnabled: boolean, warmedUp: boolean, revision?: ResourceRevision): CallConsentState;
/** Receipt lifetime measured from issuance under the snapshot locks, including queue time. */
export declare const CONSENT_RECEIPT_TTL_SECONDS: 60;
/**
 * Opaque receipt: `cr1_` followed by 342 canonical unpadded base64url characters for 256 bytes.
 * Use a fresh randomized, authenticated seal over a fixed-size padded record. Bind the purpose and
 * version, authenticated viewer, immutable friendship ID, all three projected bits, private
 * confirmation generation and absolute expiry. Exclude the friend's raw toggle and device or
 * session data. Keep receipts out of URLs, logs, analytics, persistent app storage and pushes.
 *
 * Check server time after taking the confirm locks. The receipt expires at issue time plus
 * `CONSENT_RECEIPT_TTL_SECONDS`, including equality. Retries leave the expiry as issued.
 * Clients treat receipts as opaque and sync again if a server restart invalidates them.
 */
export declare const ConsentReceipt: z.ZodString;
export type ConsentReceipt = z.infer<typeof ConsentReceipt>;
/**
 * Response to GET and PUT `/v2/friendships/:id/call-consent`. GET has no body. PUT takes
 * `CallConsentUpdate` and requires its friendship ID to match the path.
 */
export declare const CallConsentOffer: z.ZodObject<{
    friendshipId: z.ZodString;
    mine: z.ZodBoolean;
    mutual: z.ZodBoolean;
    warmedUp: z.ZodBoolean;
    receipt: z.ZodString;
}, z.core.$strict>;
export type CallConsentOffer = z.infer<typeof CallConsentOffer>;
/**
 * Body for POST `/v2/friendships/:id/call-consent/confirm`. Authenticate and check active
 * membership in the path friendship before disclosing receipt validity.
 */
export declare const CallConsentConfirm: z.ZodObject<{
    receipt: z.ZodString;
}, z.core.$strict>;
export type CallConsentConfirm = z.infer<typeof CallConsentConfirm>;
/** Successful confirm response. The revision belongs to the submitted offer. */
export declare const CallConsentConfirmed: z.ZodObject<{
    revision: z.ZodInt;
}, z.core.$strict>;
export type CallConsentConfirmed = z.infer<typeof CallConsentConfirmed>;
export declare const CallConsentConfirmErrorCode: z.ZodEnum<{
    suspended: "suspended";
    bad_request: "bad_request";
    invalid_request: "invalid_request";
    unauthorized: "unauthorized";
    not_found: "not_found";
    conflict: "conflict";
    receipt_expired: "receipt_expired";
    rate_limited: "rate_limited";
    internal: "internal";
}>;
export type CallConsentConfirmErrorCode = z.infer<typeof CallConsentConfirmErrorCode>;
/** Error response from POST `/v2/friendships/:id/call-consent/confirm`. */
export declare const CallConsentConfirmError: z.ZodObject<{
    error: z.ZodEnum<{
        suspended: "suspended";
        bad_request: "bad_request";
        invalid_request: "invalid_request";
        unauthorized: "unauthorized";
        not_found: "not_found";
        conflict: "conflict";
        receipt_expired: "receipt_expired";
        rate_limited: "rate_limited";
        internal: "internal";
    }>;
}, z.core.$strict>;
export type CallConsentConfirmError = z.infer<typeof CallConsentConfirmError>;
/**
 * Server-side warm-up policy. Every threshold is configuration (env `WARMUP_MIN_MESSAGES_EACH`,
 * `WARMUP_MIN_AGE_HOURS`); the defaults below are hypotheses to test (Amendment 2), not constants.
 */
export interface WarmupPolicy {
    minMessagesEach: number;
    minAgeHours: number;
}
/** [hypothesis] Default: 5 messages from each side. */
export declare const DEFAULT_WARMUP_MIN_MESSAGES_EACH = 5;
/** [hypothesis] Default: 24 hours of friendship (plus at least one message from each side). */
export declare const DEFAULT_WARMUP_MIN_AGE_HOURS = 24;
export declare const DEFAULT_WARMUP_POLICY: WarmupPolicy;
/** Facts the server counts from its own store (never sent to a client). */
export interface WarmupFacts {
    /** Messages each side has sent in this friendship. */
    messagesFromA: number;
    messagesFromB: number;
    friendsSince: Date;
}
/**
 * Has this friendship reached warm-up? TRUE when BOTH sides have sent at least `minMessagesEach`
 * messages (never fewer than one, even if configured as 0), OR the friendship is at least `minAgeHours` old AND each side has sent at least one message.
 * Invalid input (negative or non-integer counts or thresholds, an invalid date) throws instead of
 * defaulting. The server should persist the first time this is true (warm-up never reverts).
 */
export declare function friendshipWarmedUp(facts: WarmupFacts, policy: WarmupPolicy, now: Date): boolean;
/**
 * Quiet hours as minutes after 00:00 UTC (the app converts from local time and re-syncs on time zone
 * or DST changes), so the server never stores a time zone, which would hint at location. A window may
 * wrap past midnight (start > end). start === end is rejected as ambiguous.
 */
export declare const QuietHours: z.ZodObject<{
    startUtcMinute: z.ZodInt;
    endUtcMinute: z.ZodInt;
}, z.core.$strict>;
export type QuietHours = z.infer<typeof QuietHours>;
/**
 * Account-wide call settings, visible only to the account itself. `PUT /v1/me/call-settings` takes a
 * `CallSettingsUpdate` (the client never sends a revision). Replies and the `call_settings.updated` event carry
 * `CallSettingsState`, which adds the account's settings `revision` (a plain counter: it only concerns the account's
 * own value, so it has no privacy cost). `CallSettings` is the same strict shape as `CallSettingsUpdate` and stays
 * revision-free, because today's backend and app still parse the PUT body with it; slices 2 and 3 move them to
 * `CallSettingsUpdate` and `CallSettingsState`. Every consumer MUST parse settings replies and the event with
 * `CallSettingsState` (never `CallSettings`), or a versioned reply is rejected (F-T-028-401/501, D-103); the app
 * switches before the backend sends a revision. The revision is optional until slice 1b.
 */
export declare const CallSettingsUpdate: z.ZodObject<{
    receiveCalls: z.ZodBoolean;
    quietHours: z.ZodNullable<z.ZodObject<{
        startUtcMinute: z.ZodInt;
        endUtcMinute: z.ZodInt;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type CallSettingsUpdate = z.infer<typeof CallSettingsUpdate>;
export declare const CallSettings: z.ZodObject<{
    receiveCalls: z.ZodBoolean;
    quietHours: z.ZodNullable<z.ZodObject<{
        startUtcMinute: z.ZodInt;
        endUtcMinute: z.ZodInt;
    }, z.core.$strict>>;
}, z.core.$strict>;
export type CallSettings = CallSettingsUpdate;
export declare const CallSettingsState: z.ZodObject<{
    receiveCalls: z.ZodBoolean;
    quietHours: z.ZodNullable<z.ZodObject<{
        startUtcMinute: z.ZodInt;
        endUtcMinute: z.ZodInt;
    }, z.core.$strict>>;
    revision: z.ZodOptional<z.ZodInt>;
}, z.core.$strict>;
export type CallSettingsState = z.infer<typeof CallSettingsState>;
/** True when `utcMinute` (0-1439) falls inside the quiet-hours window. */
export declare function isWithinQuietHours(quietHours: QuietHours | null, utcMinute: number): boolean;
