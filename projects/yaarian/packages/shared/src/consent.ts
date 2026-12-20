import { z } from "zod";

import { FriendshipId } from "./common.js";

/**
 * Call consent, private and mutual, per friendship: `PUT /v1/friendships/:friendshipId/call-consent`.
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
 * Revision (T-026 design, T-028; D-039, D-053, D-093): every consent reply and `consent.updated` event carries the
 * viewer's own `revision` of this resource, so the app can order updates: a higher revision replaces a lower one, an
 * equal or lower one is discarded. It is per viewer and per friendship, and it uses the "served watermark" rule
 * (D-093): the server remembers the last value and number it showed this viewer (across all the viewer's sessions).
 * The number goes up by 1 only when the value to show differs from that last shown pair; if the value changes and
 * changes back before anything was shown to the viewer, the number does not move. So it carries no information beyond
 * the value itself, except in one short race: if a change is recorded as shown and then not sent (the friend or the
 * viewer turns consent off, or the connection drops, in between), the viewer's next read can show the number moved
 * for that one change (projects/yaarian/docs/revision-design.md section 1). Block and unfriend remove the
 * friendship, and with it this resource and its revision. During the rollout (expand, then tighten in slice 1b)
 * `revision` is optional; how the app treats a reply without one is set by slice 3 (design section 6).
 */

/** A resource revision: a positive safe integer that never decreases for one viewer and one resource. */
export const ResourceRevision = z.int().min(1);
export type ResourceRevision = z.infer<typeof ResourceRevision>;

export const CallConsentUpdate = z.strictObject({
  friendshipId: FriendshipId,
  enabled: z.boolean(),
});
export type CallConsentUpdate = z.infer<typeof CallConsentUpdate>;

export const CallConsentState = z
  .strictObject({
    friendshipId: FriendshipId,
    mine: z.boolean(),
    mutual: z.boolean(),
    /** The friendship is warmed up, so call consent may be turned on (Amendment 2). */
    warmedUp: z.boolean(),
    /** The viewer's served-watermark revision of this resource (D-093); optional until slice 1b. */
    revision: ResourceRevision.optional(),
  })
  .refine((state) => state.mine || !state.mutual, "mutual consent requires my own consent")
  .refine((state) => state.warmedUp || !state.mine, "call consent requires a warmed-up friendship");
export type CallConsentState = z.infer<typeof CallConsentState>;

/** Builds the viewer's consent view; the friend's raw toggle never leaves this function. */
export function projectConsentState(
  friendshipId: FriendshipId,
  viewerEnabled: boolean,
  friendEnabled: boolean,
  warmedUp: boolean,
  revision?: ResourceRevision,
): CallConsentState {
  return CallConsentState.parse({
    friendshipId,
    mine: viewerEnabled,
    mutual: viewerEnabled && friendEnabled,
    warmedUp,
    ...(revision === undefined ? {} : { revision }),
  });
}

/**
 * Server-side warm-up policy. Every threshold is configuration (env `WARMUP_MIN_MESSAGES_EACH`,
 * `WARMUP_MIN_AGE_HOURS`); the defaults below are hypotheses to test (Amendment 2), not constants.
 */
export interface WarmupPolicy {
  minMessagesEach: number;
  minAgeHours: number;
}

/** [hypothesis] Default: 5 messages from each side. */
export const DEFAULT_WARMUP_MIN_MESSAGES_EACH = 5;
/** [hypothesis] Default: 24 hours of friendship (plus at least one message from each side). */
export const DEFAULT_WARMUP_MIN_AGE_HOURS = 24;

export const DEFAULT_WARMUP_POLICY: WarmupPolicy = {
  minMessagesEach: DEFAULT_WARMUP_MIN_MESSAGES_EACH,
  minAgeHours: DEFAULT_WARMUP_MIN_AGE_HOURS,
};

/** Facts the server counts from its own store (never sent to a client). */
export interface WarmupFacts {
  /** Messages each side has sent in this friendship. */
  messagesFromA: number;
  messagesFromB: number;
  friendsSince: Date;
}

const MS_PER_HOUR = 3_600_000;

function nonNegativeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && value >= 0;
}

/**
 * Has this friendship reached warm-up? TRUE when BOTH sides have sent at least `minMessagesEach`
 * messages (never fewer than one, even if configured as 0), OR the friendship is at least `minAgeHours` old AND each side has sent at least one message.
 * Invalid input (negative or non-integer counts or thresholds, an invalid date) throws instead of
 * defaulting. The server should persist the first time this is true (warm-up never reverts).
 */
export function friendshipWarmedUp(facts: WarmupFacts, policy: WarmupPolicy, now: Date): boolean {
  const counts = [facts.messagesFromA, facts.messagesFromB, policy.minMessagesEach, policy.minAgeHours];
  if (!counts.every(nonNegativeInteger)) throw new RangeError("warm-up counts and thresholds must be integers >= 0");
  if (Number.isNaN(facts.friendsSince.getTime()) || Number.isNaN(now.getTime())) {
    throw new RangeError("warm-up dates must be valid");
  }
  const fewest = Math.min(facts.messagesFromA, facts.messagesFromB);
  if (fewest >= Math.max(policy.minMessagesEach, 1)) return true;
  const ageMs = now.getTime() - facts.friendsSince.getTime();
  return fewest >= 1 && ageMs >= policy.minAgeHours * MS_PER_HOUR;
}

const MINUTES_PER_DAY = 1440;

/**
 * Quiet hours as minutes after 00:00 UTC (the app converts from local time and re-syncs on time zone
 * or DST changes), so the server never stores a time zone, which would hint at location. A window may
 * wrap past midnight (start > end). start === end is rejected as ambiguous.
 */
export const QuietHours = z
  .strictObject({
    startUtcMinute: z.int().min(0).max(MINUTES_PER_DAY - 1),
    endUtcMinute: z.int().min(0).max(MINUTES_PER_DAY - 1),
  })
  .refine((q) => q.startUtcMinute !== q.endUtcMinute, "quiet hours must not start and end at the same minute");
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
export const CallSettingsUpdate = z.strictObject({
  /** Global switch: when false, no friend can ring this account, whatever the per-friend consent. */
  receiveCalls: z.boolean(),
  quietHours: QuietHours.nullable(),
});
export type CallSettingsUpdate = z.infer<typeof CallSettingsUpdate>;

export const CallSettings = CallSettingsUpdate;
export type CallSettings = CallSettingsUpdate;

export const CallSettingsState = CallSettingsUpdate.extend({
  revision: ResourceRevision.optional(),
});
export type CallSettingsState = z.infer<typeof CallSettingsState>;

/** True when `utcMinute` (0-1439) falls inside the quiet-hours window. */
export function isWithinQuietHours(quietHours: QuietHours | null, utcMinute: number): boolean {
  if (quietHours === null) return false;
  const { startUtcMinute: start, endUtcMinute: end } = quietHours;
  return start < end ? utcMinute >= start && utcMinute < end : utcMinute >= start || utcMinute < end;
}
