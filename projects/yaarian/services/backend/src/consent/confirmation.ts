import { ResourceRevision } from "@yaarian/shared";
import type { PoolClient } from "pg";

import type { FriendRow } from "../friends.js";
import { HttpError } from "../http.js";
import { openReceipt } from "./receipts.js";

export function viewerSide(friendship: FriendRow, viewer: string) {
  return friendship.account_a === viewer ? "a" : "b";
}

export async function confirmOffer(db: PoolClient, friendship: FriendRow, viewer: string, receipt: string) {
  const offered = openReceipt(receipt, viewer, friendship.id);
  if (!offered) throw new HttpError(409, "conflict");
  if (Date.now() >= offered.expiresAt) throw new HttpError(410, "receipt_expired");
  const side = viewerSide(friendship, viewer);
  if (offered.generation !== friendship[`consent_generation_${side}`]) throw new HttpError(409, "conflict");

  const previous = friendship[`consent_confirmed_revision_${side}`];
  const same = friendship[`consent_confirmed_value_${side}`] === offered.value;
  const revision = ResourceRevision.parse(previous === null ? 1 : Number(previous) + Number(!same));
  // The generation read above is checked again by the write itself: the account lock that once serialized two confirms of one
  // receipt is gone (S5b), and a confirm that lost the race would otherwise replay the receipt. The write waits for the winner's row
  // lock and then re-evaluates the condition on the new row version, so the loser changes nothing and answers as the stale read does.
  const written = await db.query(`
    UPDATE friendships SET consent_confirmed_revision_${side} = $2, consent_confirmed_value_${side} = $3,
      consent_generation_${side} = consent_generation_${side} + 1
    WHERE id = $1 AND consent_generation_${side} = $4
  `, [friendship.id, revision, offered.value, offered.generation]);
  if (written.rowCount !== 1) throw new HttpError(409, "conflict");
  return { revision };
}
