import { renderIntro, type AccountId, type FriendRequest } from "@yaarian/shared";

export type RequestAction = "accept" | "decline" | "cancel";

export interface RequestRow {
  id: FriendRequest["id"];
  introText: string;
  direction: "incoming" | "outgoing";
  /** The other account (sender of an incoming request, recipient of an outgoing one). */
  counterpart: AccountId;
  /** Only a pending request can be acted on: recipient accepts/declines, sender cancels. */
  actions: readonly RequestAction[];
}

function row(request: FriendRequest, direction: RequestRow["direction"]): RequestRow {
  const pending = request.status === "pending";
  const actions: readonly RequestAction[] = !pending ? [] : direction === "incoming" ? ["accept", "decline"] : ["cancel"];
  return { id: request.id, introText: renderIntro(request), direction, counterpart: direction === "incoming" ? request.from : request.to, actions };
}

/**
 * Splits the server's single list (both directions) by `to === me`: pending requests only, newest first
 * within each direction. Requests that involve neither side of `me` are dropped.
 */
export function inboxRows(
  items: readonly FriendRequest[],
  me: AccountId,
): { incoming: RequestRow[]; outgoing: RequestRow[] } {
  const pendingNewestFirst = items
    .filter((request) => request.status === "pending")
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return {
    incoming: pendingNewestFirst.filter((r) => r.to === me).map((r) => row(r, "incoming")),
    outgoing: pendingNewestFirst.filter((r) => r.from === me).map((r) => row(r, "outgoing")),
  };
}

/** Applies a `friend.request.received|updated` event: replaces by id or adds it (ignores others' requests). */
export function applyRequestEvent(
  items: readonly FriendRequest[],
  request: FriendRequest,
  me: AccountId,
): readonly FriendRequest[] {
  if (request.to !== me && request.from !== me) return items;
  return [...items.filter((item) => item.id !== request.id), request];
}

/**
 * Combines a fetched list with requests a live event or an action already updated while the fetch was in
 * flight: for the same id the already-held (live) entry wins, so a stale snapshot cannot undo it.
 */
export function mergeRequests(loaded: readonly FriendRequest[], current: readonly FriendRequest[] | null): readonly FriendRequest[] {
  const held = current ?? [];
  const heldIds = new Set(held.map((request) => request.id));
  return [...loaded.filter((request) => !heldIds.has(request.id)), ...held];
}
