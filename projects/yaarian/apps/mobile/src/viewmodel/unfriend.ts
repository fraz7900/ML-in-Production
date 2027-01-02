import type { AccountId, Friendship, FriendshipId } from "@yaarian/shared";

import type { ApiClient } from "../api/client";
import { ApiError } from "../api/errors";
import { canForgetAsked, canForgetFriend, forgetAsked, forgetFriend, nextAskedReadSeq } from "./askedRequests";
import { BLOCK_CHAT_TEXT, BLOCK_REPORT_FIRST_TEXT } from "./block";
import { errorText } from "./errorText";

export const REMOVE_FRIEND_LABEL = "Remove friend";
export const KEEP_FRIEND_LABEL = "Keep";
export const removeTitle = (name: string): string => `Remove ${name}?`;
export const removeText = (name: string): string =>
  [
    "You won't be friends any more.",
    BLOCK_CHAT_TEXT,
    `We don't send ${name} a message about it.`,
    "You can become friends again later, with a new, empty chat.",
    BLOCK_REPORT_FIRST_TEXT,
  ].join("\n");
export const removedText = (name: string): string => `${name} is not your friend any more.`;

/** A 4xx answer refuses the request; after anything else (503, no answer) the friend may be removed. */
export const removeRefused = (error: unknown): boolean => error instanceof ApiError && error.status >= 400 && error.status < 500;
export const removeFailureText = (name: string, error: unknown): string =>
  error instanceof ApiError && removeRefused(error) ? errorText(error.code) : `We don't know if ${name} was removed. Please try again.`;

/** What became of my removal of one friendship. It belongs to the sign-in, not to the screen that asked. */
export interface Removal {
  friend: AccountId;
  since: string;
  running: boolean;
  done: boolean;
  /** Asked and not refused: how this friendship goes is my doing. */
  tried: boolean;
  /** "… is not your friend any more." was said. */
  said: boolean;
  failure: string | null;
  /** The chat learned that it is over while this ran: the number of the newest read of the friends then. */
  overAt?: number | undefined;
}
export type RemovalOutcome = "done" | "refused" | "unknown";

interface Store {
  entries: ReadonlyMap<FriendshipId, Removal>;
  readonly watching: Set<() => void>;
  readonly settled: Set<(friendship: Friendship, outcome: RemovalOutcome) => void>;
}
const stores = new WeakMap<object, Store>();
const storeOf = (key: object): Store => {
  const known = stores.get(key);
  if (known !== undefined) return known;
  const made: Store = { entries: new Map(), watching: new Set(), settled: new Set() };
  stores.set(key, made);
  return made;
};
const publish = (store: Store, entries: Store["entries"]): void => {
  store.entries = entries;
  for (const heard of [...store.watching]) heard();
};
const change = (key: object, id: FriendshipId, patch: Partial<Removal>): void => {
  const store = storeOf(key);
  const now = store.entries.get(id);
  if (now !== undefined) publish(store, new Map(store.entries).set(id, { ...now, ...patch }));
};

export const removalsOf = (key: object): Store["entries"] => storeOf(key).entries;
export const subscribeRemovals = (key: object, heard: () => void): (() => void) => {
  const { watching } = storeOf(key);
  watching.add(heard);
  return () => void watching.delete(heard);
};
export const onRemovalSettled = (key: object, heard: (friendship: Friendship, outcome: RemovalOutcome) => void): (() => void) => {
  const { settled } = storeOf(key);
  settled.add(heard);
  return () => void settled.delete(heard);
};
export const markRemovalSaid = (key: object, id: FriendshipId): void => change(key, id, { said: true });
export const unmarkRemovalSaid = (key: object, id: FriendshipId): void => change(key, id, { said: false });
export const dismissRemovalFailure = (key: object, id: FriendshipId): void => {
  if (removalsOf(key).get(id)?.failure) change(key, id, { failure: null });
};
export const markRemovalOver = (key: object, id: FriendshipId, readsAsked: number): void => {
  if (removalsOf(key).get(id)?.running) change(key, id, { overAt: readsAsked });
};
/** A newer list holds the friendship: it was not over for good. */
export const unmarkRemovalOver = (key: object, id: FriendshipId): void => change(key, id, { overAt: undefined });
/** The screens were built again and number their reads from 1. */
export const restartRemovalOver = (key: object): void => {
  for (const [id, { overAt }] of removalsOf(key)) if (overAt !== undefined) change(key, id, { overAt: 0 });
};
/** With the sign-in. A later answer finds no entry, so it changes and says nothing. */
export const clearRemovals = (key: object): void => publish(storeOf(key), new Map());

/** One request at a time for a friendship, and one success, whatever is on screen. */
export function removeFriend(key: object, api: Pick<ApiClient, "unfriend">, friendship: Friendship): void {
  const { id, friend, friendHandle, since } = friendship;
  const before = removalsOf(key).get(id);
  if (before?.running || before?.done) return;
  const store = storeOf(key);
  // A new try is answered with its own words, whatever an earlier one said.
  publish(store, new Map(store.entries).set(id, { friend, since, running: true, done: false, tried: true, said: false, failure: null }));
  const open = () => removalsOf(key).get(id)?.done === false;
  const startedAt = nextAskedReadSeq(key); // what is remembered after this is newer than the friendship
  const tell = (outcome: RemovalOutcome) => {
    for (const heard of [...store.settled]) heard(friendship, outcome);
  };
  const succeeded = () => {
    if (!open()) return;
    change(key, id, { running: false, done: true, failure: null });
    if (canForgetFriend(key, friend, startedAt)) forgetFriend(key, friend);
    if (canForgetAsked(key, friend, startedAt)) forgetAsked(key, friend);
    tell("done");
  };
  void api.unfriend(id, succeeded).then(succeeded, (error: unknown) => {
    if (!open()) return;
    const refused = removeRefused(error);
    change(key, id, { running: false, tried: !refused, failure: removeFailureText(friendHandle, error) });
    tell(refused ? "refused" : "unknown");
  });
}
