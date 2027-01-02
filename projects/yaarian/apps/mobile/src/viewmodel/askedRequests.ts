import type { AccountId } from "@yaarian/shared";

/** Confirmed requests and pending attempts in the current sign-in (F-T-054-73, 146). */
const bySession = new WeakMap<object, Set<AccountId>>();
const inFlight = new WeakMap<object, Set<AccountId>>();
/** Asked ones of which all that is known is that a send was refused as a conflict. */
const conflicted = new WeakMap<object, Set<AccountId>>();
const doneAt = new WeakMap<object, Map<AccountId, number>>();
const friends = new WeakMap<object, Set<AccountId>>();
const friendDoneAt = new WeakMap<object, Map<AccountId, number>>();
const seq = new WeakMap<object, number>();
const listeners = new WeakMap<object, Set<() => void>>();

const setOf = <T>(map: WeakMap<object, Set<T>>, api: object): Set<T> => {
  const existing = map.get(api);
  if (existing !== undefined) return existing;
  const created = new Set<T>();
  map.set(api, created);
  return created;
};
const bump = (api: object): number => {
  const next = (seq.get(api) ?? 0) + 1;
  seq.set(api, next);
  return next;
};
const notify = (api: object): void => {
  for (const fn of [...(listeners.get(api) ?? [])]) fn();
};
const noteConfirmation = (timestamps: typeof doneAt, api: object, id: AccountId, readSeq: number): void => {
  const map = timestamps.get(api) ?? new Map<AccountId, number>();
  map.set(id, Math.max(readSeq, map.get(id) ?? 0));
  timestamps.set(api, map);
};

export const subscribeAsked = (api: object, fn: () => void): (() => void) => {
  const group = setOf(listeners, api);
  group.add(fn);
  return () => void group.delete(fn);
};
export const confirmedAsked = (api: object, id: AccountId): boolean => bySession.get(api)?.has(id) ?? false;
export const wasAsked = (api: object, id: AccountId): boolean => confirmedAsked(api, id) || (inFlight.get(api)?.has(id) ?? false);
export const rememberAsked = (api: object, id: AccountId, readSeq = 0): void => {
  setOf(bySession, api).add(id);
  conflicted.get(api)?.delete(id);
  noteConfirmation(doneAt, api, id, readSeq);
  notify(api);
};
export const isConflictAsked = (api: object, id: AccountId): boolean => conflicted.get(api)?.has(id) ?? false;
export const rememberConflict = (api: object, id: AccountId): void => { setOf(conflicted, api).add(id); notify(api); };
export const forgetAsked = (api: object, id: AccountId): void => {
  bySession.get(api)?.delete(id);
  conflicted.get(api)?.delete(id);
  notify(api);
};
export const startSendingAsked = (api: object, id: AccountId): void => { setOf(inFlight, api).add(id); notify(api); };
export const finishSendingAsked = (api: object, id: AccountId, keep: boolean): void => {
  inFlight.get(api)?.delete(id);
  if (keep) rememberAsked(api, id, bump(api));
  else notify(api);
};
export const nextAskedReadSeq = (api: object): number => bump(api);
export const canForgetAsked = (api: object, id: AccountId, readSeq: number): boolean =>
  !(inFlight.get(api)?.has(id) ?? false) && readSeq > (doneAt.get(api)?.get(id) ?? 0);
export const isKnownFriend = (api: object, id: AccountId): boolean => friends.get(api)?.has(id) ?? false;
export const rememberFriend = (api: object, id: AccountId, readSeq: number): void => {
  setOf(friends, api).add(id);
  noteConfirmation(friendDoneAt, api, id, readSeq);
  notify(api);
};
export const forgetFriend = (api: object, id: AccountId): void => {
  if (friends.get(api)?.delete(id)) notify(api);
};
export const canForgetFriend = (api: object, id: AccountId, readSeq: number): boolean =>
  readSeq > (friendDoneAt.get(api)?.get(id) ?? 0);
export const cancelSendingAsked = (api: object): void => { inFlight.delete(api); notify(api); };
export const clearAskedRequests = (api: object): void => {
  for (const map of [bySession, inFlight, conflicted, doneAt, friends, friendDoneAt, seq]) map.delete(api);
  notify(api);
};
