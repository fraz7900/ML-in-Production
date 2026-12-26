import type { AccountId } from "@yaarian/shared";

/** People to whom a friend request was sent in the current sign-in, scoped to `api` (F-T-054-73). Cleared on sign-out. */
const bySession = new WeakMap<object, Set<AccountId>>();

const setFor = (api: object): Set<AccountId> => {
  let set = bySession.get(api);
  if (set === undefined) {
    set = new Set<AccountId>();
    bySession.set(api, set);
  }
  return set;
};

export const wasAsked = (api: object, accountId: AccountId): boolean => bySession.get(api)?.has(accountId) ?? false;
export const rememberAsked = (api: object, accountId: AccountId): void => {
  setFor(api).add(accountId);
};
export const forgetAsked = (api: object, accountId: AccountId): void => {
  bySession.get(api)?.delete(accountId);
};
export const clearAskedRequests = (api: object): void => {
  bySession.delete(api);
};
