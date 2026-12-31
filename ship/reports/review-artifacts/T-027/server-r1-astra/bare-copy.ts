// T-027 slice 2: removing a friend (contract: the comment "Unfriend" above `Friendship` in packages/shared).
import { FriendshipId } from "@yaarian/shared";
import type { FastifyInstance } from "fastify";
import type { PoolClient } from "pg";

import { withinCallWait } from "../auth/close-account.js";
import { viewer } from "../auth/routes.js";
import { endLiveCall } from "../calls/end.js";
import type { CallRow } from "../calls/routes.js";
import { dbNow, lockMembership, one, type Account, type Db } from "../db.js";
import { change, type Deliver } from "../delivery.js";
import { HttpError, param } from "../http.js";
import type { Services } from "../services.js";

interface Own { account_a: string; account_b: string; removed_at: Date | null; status: Account["status"] }

// Unlike every other friendship route, one that has ended is found too. An id that is no friendship of the caller is
// not refused: a 404 for an erased row would tell a deletion from a block (D-643).
async function ownFriendship(db: Db, id: string, me: string): Promise<Own | undefined> {
  const row = await one<Own>(db, `SELECT f.account_a, f.account_b, f.removed_at, a.status
    FROM friendships f JOIN accounts a ON a.id = $2 WHERE f.id = $1 AND $2 IN (f.account_a, f.account_b)`, [id, me]);
  if (row && row.status !== "active") throw new HttpError(401, "unauthorized");
  return row ?? undefined;
}

// One transaction: the friendship, both consents and every live call of the two. Nothing is told of the friendship.
async function removeFriendship(db: PoolClient, deliver: Deliver, services: Services, id: string, me: string,
  { account_a: a, account_b: b }: Own): Promise<void> {
  await lockMembership(db, a, b);
  const still = await ownFriendship(db, id, me);
  if (!still || still.removed_at) return;
  if (await one(db, 'SELECT 1 FROM friendships WHERE id=$1 AND chat_erased_at IS NOT NULL',[id])) return;

  await db.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1 AND removed_at IS NULL", [id]);
  await db.query("DELETE FROM consents WHERE friendship_id = $1", [id]);
  // Waited for, not skipped as a block does: all of it or nothing. A short wait, so that a block is not held up behind it.
  const calls = await withinCallWait(db, () => db.query<CallRow>(`
    SELECT * FROM calls WHERE state IN ('ringing','accepted')
    AND ((caller = $1 AND callee = $2) OR (caller = $2 AND callee = $1)) ORDER BY id FOR UPDATE`, [a, b]));
  const now = await dbNow(db);
  for (const call of calls.rows) {
    await endLiveCall(db, deliver, services, call, now, { cause: "hangup", by: me, closeRoom: "now" });
  }
}

export function registerUnfriend(app: FastifyInstance, services: Services): void {
  const { pool } = services;
  app.delete("/v1/friendships/:id", async (request, reply) => {
    const me = await viewer(pool, request);
    const id = param(request, "id", FriendshipId);
    // A plain read first, so that a repeated removal takes no pair key.
    const found = await ownFriendship(pool, id, me);
    if (!found || found.removed_at) return reply.code(204).send();
    let stored = false;
    await change(pool, (db, deliver) => removeFriendship(db, deliver, services, id, me, found),
      { afterCommit: () => { stored = true; } }).catch((error: unknown) => {
      // As for a block (D-472): what is stored answers 204 whatever becomes of the room.
      if (!stored) throw error;
      services.warnUnfriendRoomClose?.();
    });
    return reply.code(204).send();
  });
}
