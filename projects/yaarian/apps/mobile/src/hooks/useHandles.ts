import type { AccountId } from "@yaarian/shared";
import { useEffect, useMemo, useState } from "react";

import type { ApiClient } from "../api/client";
import { HandleBook, UNKNOWN_HANDLE } from "../viewmodel/handleBook";

export { UNKNOWN_HANDLE };

/** Handles for account ids (see `HandleBook`): a generic name until the lookup answers. */
export function useHandles(api: ApiClient, ids: readonly AccountId[]): (id: AccountId) => string {
  const [, setVersion] = useState(0);
  const book = useMemo(() => new HandleBook((id) => api.getProfile(id), () => setVersion((version) => version + 1)), [api]);
  const key = [...new Set(ids)].sort().join(",");
  useEffect(() => {
    book.request(key === "" ? [] : (key.split(",") as AccountId[]));
  }, [book, key]);
  return (id) => book.get(id);
}
