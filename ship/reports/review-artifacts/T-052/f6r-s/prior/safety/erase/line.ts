// T-052 F1: reading and advancing the single stored erase line (e6-design section 3).
// No loop and no log word here (F6 owns those); callers receive `erase_waits_for_clock` as a value.
import type { Pool } from "pg";

import { one, transact, type Db } from "../../db.js";

export type LineWaitReason = "clock_behind" | "clock_ahead";

export interface LineAdvance {
  status: "ok" | "erase_waits_for_clock";
  line: Date;
  reason?: LineWaitReason;
}

interface LineState {
  line: Date;
  behind: boolean;
  ahead: boolean;
}

const MISSING_LINE = "erase_line row is missing";

export async function readLine(db: Db): Promise<Date> {
  const row = await one<{ line: Date }>(db, "SELECT line FROM erase_line WHERE id = 1");
  if (!row) throw new Error(MISSING_LINE);
  return row.line;
}

async function stepLine(pool: Pool, options: { goOn: boolean; now?: string }): Promise<LineAdvance> {
  return transact(pool, async (db) => {
    const row = await one<LineState & { target: Date }>(
      db,
      `WITH sample AS (
         SELECT line, COALESCE($1::timestamptz, clock_timestamp()) AS now
         FROM erase_line WHERE id = 1 FOR UPDATE
       )
       SELECT
         line,
         (now - interval '48 hours') AS target,
         line > (now - interval '24 hours') AS behind,
         (now - interval '48 hours') - line > interval '24 hours' AS ahead
       FROM sample`,
      [options.now ?? null],
    );
    if (!row) throw new Error(MISSING_LINE);
    if (row.behind) {
      return { status: "erase_waits_for_clock", line: row.line, reason: "clock_behind" };
    }
    if (!options.goOn && row.ahead) {
      return { status: "erase_waits_for_clock", line: row.line, reason: "clock_ahead" };
    }
    const updated = await one<{ line: Date }>(
      db,
      "UPDATE erase_line SET line = GREATEST(line, $1::timestamptz) WHERE id = 1 RETURNING line",
      [row.target],
    );
    if (!updated) throw new Error(MISSING_LINE);
    return { status: "ok", line: updated.line };
  });
}

/** Advances the line to `max(line, now - 48h)` unless the clock moved back or jumped ahead more than 24h. */
export function advanceLine(pool: Pool, options?: { now?: string }): Promise<LineAdvance> {
  return stepLine(pool, { goOn: false, ...(options?.now !== undefined && { now: options.now }) });
}

/** Operator `erase go-on`: allows a forward jump past 24h, but never moves the line back. */
export function goOnLine(pool: Pool, options?: { now?: string }): Promise<LineAdvance> {
  return stepLine(pool, { goOn: true, ...(options?.now !== undefined && { now: options.now }) });
}
