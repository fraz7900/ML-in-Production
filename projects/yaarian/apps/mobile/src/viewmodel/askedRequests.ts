import type { AccountId } from "@yaarian/shared";

/** People to whom a friend request was sent in the current sign-in, scoped to `api` (F-T-054-73, 146). Cleared on sign-out. */
const bySession = new WeakMap<object, Set<AccountId>>();
const inFlightBySession = new WeakMap<object, Set<AccountId>>();
const doneAtBySession = new WeakMap<object, Map<AccountId, number>>();
const seqBySession = new WeakMap<object, number>();

const setFor = (map: WeakMap<object, Set<AccountId>>, api: object): Set<AccountId> => {
  let set = map.get(api);
  if (set === undefined) {
    set = new Set<AccountId>();
    map.set(api, set);
  }
  return set;
};

const bump = (api: object): number => {
  const next = (seqBySession.get(api) ?? 0) + 1;
  seqBySession.set(api, next);
  return next;
};

export const wasAsked = (api: object, accountId: AccountId): boolean => bySession.get(api)?.has(accountId) ?? false;
export const rememberAsked = (api: object, accountId: AccountId): void => {
  setFor(bySession, api).add(accountId);
};
export const forgetAsked = (api: object, accountId: AccountId): void => {
  bySession.get(api)?.delete(accountId);
};
export const startSendingAsked = (api: object, accountId: AccountId): void => {
  setFor(bySession, api).add(accountId);
  setFor(inFlightBySession, api).add(accountId);
};
export const finishSendingAsked = (api: object, accountId: AccountId, keep: boolean): void => {
  inFlightBySession.get(api)?.delete(accountId);
  if (!keep) {
    bySession.get(api)?.delete(accountId);
    return;
  }
  let map = doneAtBySession.get(api);
  if (map === undefined) {
    map = new Map<AccountId, number>();
    doneAtBySession.set(api, map);
  }
  map.set(accountId, bump(api));
};
export const nextAskedReadSeq = (api: object): number => bump(api);
export const canForgetAsked = (api: object, accountId: AccountId, readSeq: number): boolean =>
  !(inFlightBySession.get(api)?.has(accountId) ?? false) && readSeq > (doneAtBySession.get(api)?.get(accountId) ?? 0);
export const clearAskedRequests = (api: object): void => {
  bySession.delete(api);
  inFlightBySession.delete(api);
  doneAtBySession.delete(api);
  seqBySession.delete(api);
};
