/**
 * The asker's name on a card (T-041 S7 P6b2): read once from the profile when the request comes, 1.5 s at most, and then
 * it stays as it is for that request. Nothing is read at an end.
 */
import type { AccountId, TalkRequest } from "@yaarian/shared";

import { UNKNOWN_HANDLE } from "../viewmodel/handleBook";
import type { createTimers } from "./runtimeParts";

export const NAME_WAIT_MS = 1_500;

export type ReadProfile = (accountId: AccountId) => Promise<{ handle: string }>;

export interface AskerNames {
  /** Starts the one read of this request; `resolved` is called when its name is there. */
  want(request: Pick<TalkRequest, "id" | "requester">): void;
  /** Undefined while being read; null if there is no name to give. */
  handle(requestId: string): string | null | undefined;
  shown(requestId: string): string;
  forget(): void;
}

export function createAskerNames(
  read: ReadProfile,
  within: ReturnType<typeof createTimers>["within"],
  resolved: () => void,
): AskerNames {
  const names = new Map<string, string | null | undefined>();
  return {
    want: ({ id, requester }) => {
      if (names.has(id)) return;
      names.set(id, undefined);
      void within(NAME_WAIT_MS, () => read(requester))
        .then(({ handle }) => handle, () => null)
        .then((handle) => {
          if (!names.has(id)) return; // forgotten with the session
          names.set(id, handle);
          resolved();
        });
    },
    handle: (requestId) => names.get(requestId),
    shown: (requestId) => names.get(requestId) ?? UNKNOWN_HANDLE,
    forget: () => names.clear(),
  };
}
