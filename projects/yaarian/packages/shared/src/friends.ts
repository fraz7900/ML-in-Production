import { z } from "zod";

import {
  AccountId,
  DisplayHandle,
  FriendRequestId,
  FriendshipId,
  strangerSafeText,
  UtcTimestamp,
} from "./common.js";

/**
 * Friend requests: `POST /v1/friend-requests`, `POST /v1/friend-requests/:id/actions`.
 *
 * Nothing can be exchanged before acceptance: a request is `pending` until the recipient accepts or
 * declines, the sender cancels, or it expires. Only an accepted request creates a Friendship, and only
 * friends can chat (chat.ts) or set call consent (consent.ts). A blocked account cannot send a request
 * to the blocker (enforced server-side; see safety.ts).
 */

export const FRIEND_INTRO_MAX_LENGTH = 140;
export const FRIEND_REQUEST_TTL_DAYS = 14;

export const FriendRequestStatus = z.enum(["pending", "accepted", "declined", "cancelled", "expired"]);
export type FriendRequestStatus = z.infer<typeof FriendRequestStatus>;

/** Optional short intro shown to a stranger: no email, phone number or link (see strangerSafeText). */
export const FriendIntro = strangerSafeText(FRIEND_INTRO_MAX_LENGTH);

export const FriendRequestCreate = z.strictObject({
  to: AccountId,
  intro: FriendIntro.optional(),
});
export type FriendRequestCreate = z.infer<typeof FriendRequestCreate>;

export const FriendRequest = z.strictObject({
  id: FriendRequestId,
  from: AccountId,
  to: AccountId,
  intro: FriendIntro.optional(),
  status: FriendRequestStatus,
  createdAt: UtcTimestamp,
  expiresAt: UtcTimestamp,
});
export type FriendRequest = z.infer<typeof FriendRequest>;

/** accept/decline: recipient only. cancel: sender only. Allowed only while `pending`. */
export const FriendRequestAction = z.strictObject({
  requestId: FriendRequestId,
  action: z.enum(["accept", "decline", "cancel"]),
});
export type FriendRequestAction = z.infer<typeof FriendRequestAction>;

export const Friendship = z.strictObject({
  id: FriendshipId,
  friend: AccountId,
  friendHandle: DisplayHandle,
  since: UtcTimestamp,
});
export type Friendship = z.infer<typeof Friendship>;
