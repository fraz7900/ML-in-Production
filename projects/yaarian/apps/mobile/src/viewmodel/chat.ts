import { ChatText, type AccountId, type ChatMessage, type Friendship, type FriendshipId } from "@yaarian/shared";

import { safeIntroText } from "./discovery";

export function openerLine(friendship: Friendship, me: AccountId): string | null {
  if (friendship.opener === undefined) return null;
  const { askedBy } = friendship.opener;
  if (askedBy !== me && askedBy !== friendship.friend) return null;
  const who =
    askedBy === me
      ? "You"
      : friendship.friendHandle.trim().toLowerCase() === "you"
        ? `@${friendship.friendHandle}`
        : friendship.friendHandle;
  return `${who} asked: ${safeIntroText(friendship.opener)}`;
}

/** Messages in chronological order, deduplicated by id (a sent message may also arrive as an event). */
export function mergeMessages(existing: readonly ChatMessage[], incoming: readonly ChatMessage[]): ChatMessage[] {
  const byId = new Map<string, ChatMessage>();
  for (const message of [...existing, ...incoming]) byId.set(message.id, message);
  return [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt) || a.id.localeCompare(b.id));
}

/** Live update: only messages of the open friendship are added to it. */
export function applyChatEvent(
  messages: readonly ChatMessage[],
  openFriendship: FriendshipId,
  event: ChatMessage,
): readonly ChatMessage[] {
  return event.friendshipId === openFriendship ? mergeMessages(messages, [event]) : messages;
}

/** The text to send, trimmed, or null when it is empty or too long. */
export function validDraft(draft: string): string | null {
  const parsed = ChatText.safeParse(draft);
  return parsed.success ? parsed.data : null;
}

export function isMine(message: ChatMessage, me: AccountId): boolean {
  return message.from === me;
}
