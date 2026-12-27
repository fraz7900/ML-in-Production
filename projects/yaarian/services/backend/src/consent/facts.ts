import type { WarmupPolicy } from "@yaarian/shared";
import type { PoolClient } from "pg";

import { one } from "../db.js";
import type { FriendRow } from "../friends.js";
import { HttpError } from "../http.js";
import { warmedSql, warmupArgs } from "./warmup.js";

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
