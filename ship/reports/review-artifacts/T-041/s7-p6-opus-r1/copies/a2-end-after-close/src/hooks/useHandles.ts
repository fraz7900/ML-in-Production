import type { AccountId } from "@yaarian/shared";
import { useEffect, useSyncExternalStore } from "react";

import type { SessionScope } from "../sync/sessionScope";
import { handleBookFor, UNKNOWN_HANDLE } from "../viewmodel/handleBook";

export { UNKNOWN_HANDLE };

const NO_SUBSCRIPTION = (): (() => void) => () => undefined;
const NO_VERSION = (): number => 0;

/**
 * Handles for account ids from the session's book (see `HandleBook`): a generic name until the lookup answers. Without an
 * open session scope nothing is looked up, so no second book exists that a sign-out could miss.
 */
export function useHandles(scope: SessionScope | undefined, ids: readonly AccountId[]): (id: AccountId) => string {
  const book = scope === undefined ? null : handleBookFor(scope);
  useSyncExternalStore(book?.subscribe ?? NO_SUBSCRIPTION, book?.getVersion ?? NO_VERSION);
  const key = [...new Set(ids)].sort().join(",");
  useEffect(() => {
    book?.request(key === "" ? [] : (key.split(",") as AccountId[]));
  }, [book, key]);
  return (id) => book?.get(id) ?? UNKNOWN_HANDLE;
}
