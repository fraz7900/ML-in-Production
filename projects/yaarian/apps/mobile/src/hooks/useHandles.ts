import type { AccountId } from "@yaarian/shared";
import { useEffect, useState } from "react";

import type { ApiClient } from "../api/client";

/** Shown when a handle cannot be looked up (unknown, blocked either way, or no profile yet). */
export const UNKNOWN_HANDLE = "Someone";

/**
 * Resolves account ids to handles with `GET /v1/profiles/:id`, each id at most once. A failed lookup falls
 * back to a generic name and is never retried in a loop; nothing about the failure reaches the screen.
 */
export function useHandles(api: ApiClient, ids: readonly AccountId[]): (id: AccountId) => string {
  const [handles, setHandles] = useState<Readonly<Record<string, string>>>({});
  const key = [...new Set(ids)].sort().join(",");

  useEffect(() => {
    let cancelled = false;
    const missing = key === "" ? [] : key.split(",").filter((id) => handles[id] === undefined);
    for (const id of missing) {
      api.getProfile(id).then(
        (profile) => !cancelled && setHandles((current) => ({ ...current, [id]: profile.handle })),
        () => !cancelled && setHandles((current) => ({ ...current, [id]: UNKNOWN_HANDLE })),
      );
    }
    return () => {
      cancelled = true;
    };
    // Only a change in the set of ids triggers lookups; `handles` is read just to skip ids already resolved.
  }, [api, key]);

  return (id) => handles[id] ?? UNKNOWN_HANDLE;
}
