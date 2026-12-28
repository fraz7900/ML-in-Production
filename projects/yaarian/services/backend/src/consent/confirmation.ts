import { ResourceRevision } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one } from "../db.js";
import type { FriendRow } from "../friends.js";
import { HttpError } from "../http.js";
import { openReceipt } from "./receipts.js";

export function viewerSide(friendship: FriendRow, viewer: string) {
  return friendship.account_a === viewer ? "a" : "b";
}

export async function confirmOffer(db: PoolClient, friendship: FriendRow, viewer: string, receipt: string) {
  const offered = openReceipt(receipt, viewer, friendship.id);
  if (!offered) throw new HttpError(409, "conflict");
  // The row lock is the last wait of a confirm (the lock its UPDATE takes anyway), so the expiry and everything below are decided after
  // it, on the row read under it (F-T-029-2441). Nothing is locked after it, and every other taker of this row takes the pair keys (the
  // era barrier: the era row FOR UPDATE) before it, so no holder of the row ever waits for a lock this transaction holds.
  const current = await one<FriendRow>(db, "SELECT * FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [friendship.id]);
  if (!current) throw new HttpError(404, "not_found");
  if (Date.now() >= offered.expiresAt) throw new HttpError(410, "receipt_expired");
  const side = viewerSide(current, viewer);
  if (offered.generation !== current[`consent_generation_${side}`]) throw new HttpError(409, "conflict");

  const previous = current[`consent_confirmed_revision_${side}`];
  const same = current[`consent_confirmed_value_${side}`] === offered.value;
  const revision = ResourceRevision.parse(previous === null ? 1 : Number(previous) + Number(!same));
  // The write repeats the generation condition as a second guard against a replay (the account lock that once serialized two confirms of
  // one receipt is gone, S5b). Under the row lock above it cannot fail: the loser of a race already reads the new generation.
  const written = await db.query(`
    UPDATE friendships SET consent_confirmed_revision_${side} = $2, consent_confirmed_value_${side} = $3,
      consent_generation_${side} = consent_generation_${side} + 1
    WHERE id = $1 AND consent_generation_${side} = $4
  `, [friendship.id, revision, offered.value, offered.generation]);
  if (written.rowCount !== 1) throw new HttpError(409, "conflict");
  return { revision };
}
