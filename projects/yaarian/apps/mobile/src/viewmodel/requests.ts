import { renderIntro, type AccountId, type FriendRequest } from "@yaarian/shared";

import type { FriendRequestInbox } from "../api/endpoints";

export const EMPTY_INBOX: FriendRequestInbox = { incoming: [], outgoing: [] };

export type RequestAction = "accept" | "decline" | "cancel";

export interface RequestRow {
  id: FriendRequest["id"];
  introText: string;
  direction: "incoming" | "outgoing";
  /** Only a pending request can be acted on: recipient accepts/declines, sender cancels. */
  actions: readonly RequestAction[];
}

function row(request: FriendRequest, direction: RequestRow["direction"]): RequestRow {
  const pending = request.status === "pending";
  const actions: readonly RequestAction[] = !pending ? [] : direction === "incoming" ? ["accept", "decline"] : ["cancel"];
  return { id: request.id, introText: renderIntro(request), direction, actions };
}

/** Pending requests only, newest first within each direction. */
export function inboxRows(inbox: FriendRequestInbox): { incoming: RequestRow[]; outgoing: RequestRow[] } {
  const pendingNewestFirst = (list: readonly FriendRequest[]) =>
    list.filter((r) => r.status === "pending").sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    incoming: pendingNewestFirst(inbox.incoming).map((r) => row(r, "incoming")),
    outgoing: pendingNewestFirst(inbox.outgoing).map((r) => row(r, "outgoing")),
  };
}

/** Applies a `friend.request.received|updated` event: replaces by id or adds to the right side. */
export function applyRequestEvent(inbox: FriendRequestInbox, request: FriendRequest, me: AccountId): FriendRequestInbox {
  const side = request.to === me ? "incoming" : request.from === me ? "outgoing" : null;
  if (side === null) return inbox;
  const others = inbox[side].filter((item) => item.id !== request.id);
  return { ...inbox, [side]: [...others, request] };
}
