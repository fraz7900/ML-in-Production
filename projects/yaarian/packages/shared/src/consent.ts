import { z } from "zod";

import { FriendshipId } from "./common.js";

/**
 * Call consent, private and mutual, per friendship: `PUT /v1/friendships/:friendshipId/call-consent`.
 *
 * Each side toggles "calls with this friend" independently. A user only ever sees their own toggle
 * (`mine`) and whether BOTH are on (`mutual`). The friend's own toggle is never sent while it is not
 * mutual, so turning consent off is silent: the friend gets no event and simply sees `mutual: false`
 * on the next read. Always build the client view with `projectConsentState`.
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
  })
  .refine((state) => state.mine || !state.mutual, "mutual consent requires my own consent");
export type CallConsentState = z.infer<typeof CallConsentState>;

/** Builds the viewer's consent view; the friend's raw toggle never leaves this function. */
export function projectConsentState(
  friendshipId: FriendshipId,
  viewerEnabled: boolean,
  friendEnabled: boolean,
): CallConsentState {
  return CallConsentState.parse({
    friendshipId,
    mine: viewerEnabled,
    mutual: viewerEnabled && friendEnabled,
  });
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
