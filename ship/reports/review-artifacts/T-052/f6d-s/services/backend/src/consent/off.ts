import type { PoolClient } from "pg";

import { lockPairKeys, one } from "../db.js";
import { checkedFriendship, type FriendRow } from "../friends.js";
import { HttpError } from "../http.js";

/**
 * The locks of a consent OFF that the v3 and the legacy route share (lock-coupling-design section 3, "One serialization point
 * for calls"; D-147, D-200). An OFF takes the call key C shared (level 4) and FOR KEY SHARE on the pair's live calls (level 9):
 * every grant path of a call (creation under C exclusive; mint, accept and join under the call row FOR UPDATE) is ordered against
 * it, while cleanRoom's FOR NO KEY UPDATE is not, so a revoke never waits for LiveKit. An OFF never ends a call and never locks
 * the friend's rows.
 */

// Levels 2-3 of a legacy OFF: the plain party read (not a party: 404), then A shared on both accounts and P EXCLUSIVE (the key
// table: legacy consent routes take P exclusive; this OFF holds no account FOR UPDATE, so P orders it against lockCall, the join
// check and call creation, which reach P shared). The v3 route keeps P shared.
export async function lockOffKeys(db: PoolClient, friendshipId: string, me: string): Promise<void> {
  const friendship = await one<{ account_a: string; account_b: string }>(db,
    "SELECT account_a, account_b FROM friendships WHERE id = $1", [friendshipId]);
  if (!friendship || (friendship.account_a !== me && friendship.account_b !== me)) throw new HttpError(404, "not_found");
  await lockPairKeys(db, [friendship.account_a, friendship.account_b], "exclusive");
}

// The checks of a legacy OFF: the keys above, then the one plain read of `keyedActiveFriendship` (without taking P again), 401/404 as on main.
export async function offFriendship(db: PoolClient, friendshipId: string, me: string): Promise<FriendRow> {
  await lockOffKeys(db, friendshipId, me);
  return checkedFriendship(db, friendshipId, me);
}

// Level 9, after the writer row: the pair's live calls FOR KEY SHARE, in ID order, held to COMMIT.
export async function lockLiveCalls(db: PoolClient, friendshipId: string): Promise<void> {
  await db.query("SELECT id FROM calls WHERE friendship_id = $1 AND state IN ('ringing', 'accepted') ORDER BY id FOR KEY SHARE", [friendshipId]);
}
