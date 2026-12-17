import {
  CallConsentState,
  CallSettings,
  ChatMessage,
  FriendRequest,
  Friendship,
  type FriendshipId,
} from "@yaarian/shared";
import { z } from "zod";

/**
 * Every REST path and response shape the app uses, in one place.
 *
 * Paths documented in `@yaarian/shared` are used as written. The READ endpoints below are not documented
 * in the contract yet; they are ASSUMED here and must be aligned with the backend (T-009) by the
 * orchestrator: friend list, request inbox, message list, consent read, call-settings read, call actions.
 * Response bodies are always parsed with strict schemas built from the shared ones.
 */
export const PATHS = {
  accounts: "/v1/accounts",
  discovery: "/v1/discovery",
  myProfile: "/v1/me/profile",
  friendRequests: "/v1/friend-requests",
  friendRequestInbox: "/v1/friend-requests",
  friendRequestAction: (id: string) => `/v1/friend-requests/${id}/actions`,
  friendships: "/v1/friendships",
  messages: (id: FriendshipId) => `/v1/friendships/${id}/messages`,
  callConsent: (id: FriendshipId) => `/v1/friendships/${id}/call-consent`,
  callSettings: "/v1/me/call-settings",
  calls: "/v1/calls",
  callAction: (callId: string) => `/v1/calls/${callId}/actions`,
  callToken: (callId: string) => `/v1/calls/${callId}/token`,
  blocks: "/v1/blocks",
  reports: "/v1/reports",
  events: "/v1/events",
} as const;

const MAX_LIST_ITEMS = 200;

/** ASSUMED: `GET /v1/friend-requests` returns both directions for the calling account. */
export const FriendRequestInbox = z.strictObject({
  incoming: z.array(FriendRequest).max(MAX_LIST_ITEMS),
  outgoing: z.array(FriendRequest).max(MAX_LIST_ITEMS),
});
export type FriendRequestInbox = z.infer<typeof FriendRequestInbox>;

/** ASSUMED: `GET /v1/friendships`. */
export const FriendshipList = z.strictObject({ items: z.array(Friendship).max(MAX_LIST_ITEMS) });
export type FriendshipList = z.infer<typeof FriendshipList>;

/** ASSUMED: `GET /v1/friendships/:id/messages`, oldest first. */
export const MessageList = z.strictObject({ items: z.array(ChatMessage).max(MAX_LIST_ITEMS) });
export type MessageList = z.infer<typeof MessageList>;

export { CallConsentState, CallSettings };
