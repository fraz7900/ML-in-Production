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
const friendKind = "c.kind = 'friend'";
const friendCalls = (id: string) => `c.friendship_id = ${id} AND ${friendKind}`;
// The open room work that keeps a call: its table, the column with the call's id, since when it stands, and which rows.
const ROOM_WORK = [["room_cleanup", "call_id", "created_at", ""], ["room_provisioning", "call_id", "started_at", ""],
  ["livekit_inbox", "room_name", "received_at", " AND state = 'pending'"]] as const;
const roomWork = ROOM_WORK.map(([table, key,, only]) => `EXISTS (SELECT 1 FROM ${table} WHERE ${key} = c.id${only})`);
// A call that is over: only such a call is deleted.
const over = "c.state IN ('ended', 'expired', 'declined', 'cancelled')";
const ready = `${over}
  AND ${roomWork.map((held) => `NOT ${held}`).join("\n  AND ")}`;
const due = `EXISTS (SELECT 1 FROM friendships f WHERE f.id = $1 AND ${dueForChatEraseSql("f")})`;

/** Work left for S6, including calls that are still in use. */
export const callEraseWorkSql = (friendship: string): string =>
  `EXISTS (SELECT 1 FROM ${calls} c WHERE ${friendCalls(`${friendship}.id`)})`;

/** A call `c` of a friendship. */
export const friendCallSql = friendKind;
/** A call `c` that the step takes now: over, and held by no room work. `erase dry-run` asks the same. */
export const callReadySql = ready;
/**
 * A call `c` whose room does not excuse it: all but one that is over and that room work holds. A call that is not over
 * would stay without the room work too.
 */
export const callNotExcusedSql = `(NOT (${over}) OR NOT (${roomWork.join(" OR ")}))`;

/** A call that is left and that no room excuses: long after the end of the pair it is late. */
export const callNotHeldSql = (friendship: string): string =>
  `EXISTS (SELECT 1 FROM ${calls} c WHERE ${friendCalls(`${friendship}.id`)} AND ${callNotExcusedSql})`;

/**
 * The calls `c` of due pairs `f` that are held by room work made or received an hour ago or more: the hour counts from
 * then, not from when the pair became due, since room work open that long is something to look at. Asked from the room
 * work, of which there is little.
 */
export const waitingCallsSql = (line?: string): string => `FROM (${ROOM_WORK.map(([table, key, since, only]) =>
  `SELECT ${key} AS id FROM ${table} WHERE ${since} <= statement_timestamp() - interval '1 hour'${only}`).join(" UNION ALL ")}) w
  JOIN ${calls} c ON c.id = w.id AND ${friendKind} JOIN friendships f ON f.id = c.friendship_id
  WHERE ${dueForChatEraseSql("f", line)}`;
export const callWaitsForRoomSql = `EXISTS (SELECT 1 ${waitingCallsSql()})`;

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
