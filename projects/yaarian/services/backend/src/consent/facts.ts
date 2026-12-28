import type { WarmupPolicy } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one } from "../db.js";
import type { FriendRow } from "../friends.js";
import { HttpError } from "../http.js";
import { warmedSql, warmupArgs } from "./warmup.js";

/**
 * A consent row that the database makes with its friendship. Call this only after the friendship was read as open under the pair
 * keys (an ended or gone one is a 404 by then), so a missing row is our fault and stays loud (F-T-052-972).
 */
export function consentRow<T>(row: T | undefined): T {
  if (!row) throw new HttpError(500, "internal");
  return row;
}

/**
 * Every fact of a legacy consent reply or event, from ONE statement and so one snapshot: the friendship row (with the generation a
 * receipt is sealed on), the warm-up projection and both toggles. No account lock holds these still any more (S5b), so call it under
 * the pair keys and AFTER the last wait of the transaction, never combine it with a row or a toggle read before that wait.
 */
export async function pairFacts(db: PoolClient, friendshipId: string, viewer: string, policy: WarmupPolicy) {
  const row = await one<FriendRow & { mine: boolean; theirs: boolean; warmed: boolean }>(db, `
    SELECT f.*, ${warmedSql("f.id", 2)} AS warmed,
      EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id AND account_id = $4) AS mine,
      EXISTS (SELECT 1 FROM consents WHERE friendship_id = f.id
        AND account_id = CASE WHEN f.account_a = $4 THEN f.account_b ELSE f.account_a END) AS theirs
    FROM friendships f WHERE f.id = $1
  `, [friendshipId, ...warmupArgs(policy), viewer]);
  if (!row) throw new HttpError(404, "not_found");
  const { mine, theirs, warmed, ...friendship } = row;
  return { friendship, mine, theirs, warmed };
}
