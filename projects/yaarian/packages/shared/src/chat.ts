import { z } from "zod";

import { AccountId, FriendshipId, MessageId, UtcTimestamp } from "./common.js";

/**
 * Text chat between accepted friends only: `POST /v1/friendships/:friendshipId/messages`.
 * A message is addressed to a friendship, never to an arbitrary account, so there is no way to message
 * someone who has not accepted a friend request. The server rejects sends on a removed (e.g. blocked)
 * friendship.
 */

export const CHAT_MESSAGE_MAX_LENGTH = 1000;

export const ChatText = z.string().trim().min(1).max(CHAT_MESSAGE_MAX_LENGTH);

export const SendChatMessage = z.strictObject({
  friendshipId: FriendshipId,
  text: ChatText,
});
export type SendChatMessage = z.infer<typeof SendChatMessage>;

export const ChatMessage = z.strictObject({
  id: MessageId,
  friendshipId: FriendshipId,
  from: AccountId,
  text: ChatText,
  sentAt: UtcTimestamp,
});
export type ChatMessage = z.infer<typeof ChatMessage>;
