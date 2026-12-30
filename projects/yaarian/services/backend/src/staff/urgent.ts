// T-051 H9a: whether an urgent report waits unopened. It only reads, and writes no staff log line: it shows nobody
// anything, and the alarm job asks every minute.
import type { Pool } from "pg";

import { transactWithin } from "../budget.js";
import { one } from "../db.js";
import { ownIds, URGENT } from "./read.js";

const LOOK_BUDGET_MS = 2_000;

interface Counts { waiting: number; mine: number; oldest: number }

export async function urgentWaiting(pool: Pool, account?: string): Promise<{ line: string; code: 0 | 1 }> {
  const { waiting, mine, oldest } = await transactWithin(pool, LOOK_BUDGET_MS, async (db) => {
    await db.query("SET TRANSACTION READ ONLY");
    // Reports about the reader are apart: the staff command never shows them, so the alarm would never stop.
    return (await one<Counts>(db, `SELECT count(*) FILTER (WHERE target <> ALL($1))::int AS waiting,
        count(*) FILTER (WHERE target = ANY($1))::int AS mine,
        GREATEST(0, floor(extract(epoch FROM now() - min(created_at) FILTER (WHERE target <> ALL($1))) / 3600))::int
          AS oldest
      FROM reports WHERE closed_at IS NULL AND opened_at IS NULL AND category = ANY($2)`,
    [await ownIds(db, { staff: "", ...account !== undefined && { account } }), URGENT]))!;
  });
  return {
    line: `urgent_unopened=${waiting} oldest_hours=${waiting ? oldest : "none"} about_reader=${mine} `
      + `result=${waiting ? "waiting" : "ok"}`,
    code: waiting ? 1 : 0,
  };
}
