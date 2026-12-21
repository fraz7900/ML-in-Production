import type { PoolClient } from "pg";

import { lockCallKey, lockPairKeys, one } from "../db.js";
import { HttpError } from "../http.js";

/**
 * The locks of a consent OFF that the v3 and the legacy route share (lock-coupling-design section 3, "One serialization point
 * for calls"; D-147). An OFF takes the call key C shared (level 4) and FOR SHARE on the pair's live calls (level 9), so every grant
 * path of a call (creation under C exclusive; mint, accept and join under the call row FOR UPDATE) is ordered against it. An OFF
 * never ends a call and never locks the friend's rows.
 */

// Level 2-4 for a legacy OFF, which locks the friendship row only later: the keys (A, P shared), then C shared, before the
// transitional account FOR UPDATE that `activeFriendship` takes. A friendship the caller is no party to is a 404, as there.
export async function lockOffKeys(db: PoolClient, friendshipId: string, me: string): Promise<void> {
  const friendship = await one<{ account_a: string; account_b: string }>(db,
    "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId]);
  if (!friendship || (friendship.account_a !== me && friendship.account_b !== me)) throw new HttpError(404, "not_found");
  const pair = [friendship.account_a, friendship.account_b];
  await lockPairKeys(db, pair, "shared");
  await lockCallKey(db, pair, "shared");
}

// Level 9, after the writer row: the pair's live calls FOR SHARE, in ID order, held to COMMIT.
export async function lockLiveCalls(db: PoolClient, friendshipId: string): Promise<void> {
  await db.query("SELECT id FROM calls WHERE friendship_id = $1 AND state IN ('ringing', 'accepted') ORDER BY id FOR SHARE", [friendshipId]);
}
