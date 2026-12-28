// T-052 S5: called by the erasing loop in the mode `all`, which the start still refuses.
import type { Pool } from "pg";

import { lockErasePair, one, transact } from "../../db.js";
import { dueForChatEraseSql } from "./ended.js";

export const callEraseTables = ["call_participants", "calls"] as const;
const [participants, calls] = callEraseTables;
const BATCH_SIZE = 50;
const BUDGET_MS = 1_000;
const LOCK_TIMEOUT_MS = 250;
const ATTEMPTS = 2;
const friendCalls = (id: string) => `c.friendship_id = ${id} AND c.kind = 'friend'`;
const ready = `c.state IN ('ended', 'expired', 'declined', 'cancelled')
  AND NOT EXISTS (SELECT 1 FROM room_cleanup WHERE call_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM room_provisioning WHERE call_id = c.id)
  AND NOT EXISTS (SELECT 1 FROM livekit_inbox WHERE room_name = c.id AND state = 'pending')`;
const due = `EXISTS (SELECT 1 FROM friendships f WHERE f.id = $1 AND ${dueForChatEraseSql("f")})`;

/** Work left for S6, including calls that are still in use. */
export const callEraseWorkSql = (friendship: string): string =>
  `EXISTS (SELECT 1 FROM ${calls} c WHERE ${friendCalls(`${friendship}.id`)})`;

type Status = "deleted_batch" | "nothing_left" | "not_due" | "waits_for_room" | "retry_later";
interface CallStepResult { status: Status; deleted: number }
const result = (status: Status, deleted = 0): CallStepResult => ({ status, deleted });
class Recheck extends Error {
  constructor(readonly status: "not_due" | "waits_for_room") { super(status); }
}

/** Each attempt commits one batch at most. A failed attempt leaves the participants and calls together. */
export async function eraseCallStep(pool: Pool, friendshipId: string): Promise<CallStepResult> {
  let batchSize = BATCH_SIZE;
  let lockFailures = 0;
  while (lockFailures < ATTEMPTS) {
    try {
      return await transact(pool, async (db) => {
        await db.query(`SET LOCAL lock_timeout = ${LOCK_TIMEOUT_MS}`);
        if (!await lockErasePair(db, friendshipId)) return result("nothing_left");
        const isDue = () => one(db, `SELECT 1 WHERE ${due}`, [friendshipId]);
        if (!await isDue()) return result("not_due");

        const { rows } = await db.query<{ id: string }>(`SELECT c.id FROM ${calls} c
          WHERE ${friendCalls("$1")} AND ${ready} ORDER BY c.id LIMIT $2 FOR UPDATE OF c`, [friendshipId, batchSize]);
        if (!rows.length) {
          const left = await one(db, `SELECT 1 FROM friendships f WHERE f.id = $1 AND ${callEraseWorkSql("f")}`, [friendshipId]);
          return result(left ? "waits_for_room" : "nothing_left");
        }

        // The last DELETE takes a fresh inbox snapshot. A webhook committed later follows T3's erased-room path.
        const values = [friendshipId, rows.map(({ id }) => id)];
        await db.query(`DELETE FROM ${participants} WHERE call_id = ANY($2) AND ${due}`, values);
        const deleted = await db.query(`DELETE FROM ${calls} c WHERE c.id = ANY($2) AND ${due} AND ${ready}`, values);
        if (deleted.rowCount !== rows.length) throw new Recheck(await isDue() ? "waits_for_room" : "not_due");
        return result("deleted_batch", rows.length);
      }, { statementTimeoutMs: BUDGET_MS, transactionTimeoutMs: BUDGET_MS });
    } catch (error) {
      if (error instanceof Recheck) return result(error.status);
      if (typeof error !== "object" || !error || !("code" in error)) throw error;
      if (error.code === "23503" && "constraint" in error &&
        (error.constraint === "room_cleanup_call_id_fkey" || error.constraint === "room_provisioning_call_id_fkey")) {
        return result("waits_for_room");
      }
      // 57014: the batch did not fit in its time (every report of a deleted call is written inside it). One more try, of
      // one call; a second 57014 is thrown. So one call of this function makes at most three attempts (one time-out and up
      // to two lock failures, or two time-outs and one lock failure): about three times BUDGET_MS (measured 2.9 s), waits
      // for a connection not counted.
      if (error.code === "57014" && batchSize > 1) {
        batchSize = 1;
        continue;
      }
      if (error.code !== "55P03" && error.code !== "40P01") throw error;
      lockFailures++;
    }
  }
  return result("retry_later");
}
