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
 */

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
): CallConsentState {
  return CallConsentState.parse({
    friendshipId,
    mine: viewerEnabled,
    mutual: viewerEnabled && friendEnabled,
    warmedUp,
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

/** Account-wide call settings: `PUT /v1/me/call-settings`. Visible only to the account itself. */
export const CallSettings = z.strictObject({
  /** Global switch: when false, no friend can ring this account, whatever the per-friend consent. */
  receiveCalls: z.boolean(),
  quietHours: QuietHours.nullable(),
});
export type CallSettings = z.infer<typeof CallSettings>;

/** True when `utcMinute` (0-1439) falls inside the quiet-hours window. */
export function isWithinQuietHours(quietHours: QuietHours | null, utcMinute: number): boolean {
  if (quietHours === null) return false;
  const { startUtcMinute: start, endUtcMinute: end } = quietHours;
  return start < end ? utcMinute >= start && utcMinute < end : utcMinute >= start || utcMinute < end;
}
