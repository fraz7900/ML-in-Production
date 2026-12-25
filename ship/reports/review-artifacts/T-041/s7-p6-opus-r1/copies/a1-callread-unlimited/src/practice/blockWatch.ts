/**
 * What the asked person's cards hear about a Block (T-041 S7 P6b1): `blocked` at the tap, and `failed` only when the
 * person is surely not blocked after all: every Block of them that was tapped here was clearly refused, none is still
 * out, and the server has said nothing of its own.
 */
import type { AccountId } from "@yaarian/shared";

import type { BlockOutcome } from "../calls/CallController";

export interface BlockWatch {
  tapped(accountId: string, outcome: Promise<BlockOutcome>): void;
  /** `block.applied`: the server holds a block, from whichever phone. */
  applied(accountId: AccountId): void;
}

export function createBlockWatch(tell: { blocked(accountId: AccountId): void; failed(accountId: AccountId): void }): BlockWatch {
  const out = new Map<string, number>();
  /** Stored, or perhaps stored: no later refusal lifts these. */
  const kept = new Set<string>();
  return {
    tapped: (peerId, outcome) => {
      const accountId = peerId as AccountId;
      out.set(accountId, (out.get(accountId) ?? 0) + 1);
      tell.blocked(accountId);
      void outcome.then((result) => {
        const left = out.get(accountId)! - 1;
        out.set(accountId, left);
        if (result !== "refused") kept.add(accountId);
        else if (left === 0 && !kept.has(accountId)) tell.failed(accountId);
      });
    },
    applied: (accountId) => {
      kept.add(accountId);
      tell.blocked(accountId);
    },
  };
}
