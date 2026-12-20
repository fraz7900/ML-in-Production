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
  await db.query(`
    UPDATE friendships SET consent_confirmed_revision_${side} = $2, consent_confirmed_value_${side} = $3,
      consent_generation_${side} = consent_generation_${side} + 1
    WHERE id = $1
  `, [friendship.id, revision, offered.value]);
  return { revision };
}
