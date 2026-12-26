// T-052 F6: operator CLI for the erasing job (`node dist/safety/erase/main.js check|dry-run|go-on`).
// Prints ONLY counts, status words, and timestamps — never a handle, message text, or account/friendship id.
import { Pool } from "pg";

import { readConfig } from "../../config.js";
import { one } from "../../db.js";
import { endedForGoodAtSql, eraseLineSql } from "./ended.js";
import { goOnLine } from "./line.js";
import { ERASE_LATE_HOURS } from "./loop.js";

export type EraseCommand = "check" | "dry-run" | "go-on";

interface CheckRow {
  due: number;
  late: number;
  waiting_for_clock: boolean;
  oldest_hours: number | null;
}

interface DryRunRow {
  due_chats: number;
  due_messages: number;
}

export async function runEraseCommand(
  pool: Pool,
  command: string | undefined,
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Promise<number> {
  const ended = endedForGoodAtSql("f");

  if (command === "check") {
    const row = await one<CheckRow>(
      pool,
      `WITH state AS (
         SELECT line, clock_timestamp() AS now FROM erase_line WHERE id = 1
       ),
       due_pairs AS (
         SELECT ${ended} AS ended_at
         FROM friendships f
         WHERE f.chat_erased_at IS NULL
           AND ${ended} < ${eraseLineSql}
       )
       SELECT
         (SELECT count(*)::int FROM due_pairs) AS due,
         (SELECT count(*)::int FROM due_pairs WHERE ended_at < clock_timestamp() - interval '${ERASE_LATE_HOURS} hours') AS late,
         COALESCE((SELECT line > (now - interval '24 hours') OR (now - interval '48 hours') - line > interval '24 hours' FROM state), true) AS waiting_for_clock,
         (SELECT (EXTRACT(EPOCH FROM (clock_timestamp() - min(ended_at))) / 3600.0)::float FROM due_pairs) AS oldest_hours`,
    );
    if (!row) {
      write("status=erase_waits_for_clock");
      return 1;
    }
    const oldest = row.oldest_hours === null ? "none" : row.oldest_hours.toFixed(1);
    write(`due=${row.due} late=${row.late} waiting_for_clock=${row.waiting_for_clock} oldest_hours=${oldest}`);
    return row.late > 0 ? 1 : 0;
  }

  if (command === "dry-run") {
    const row = await one<DryRunRow>(
      pool,
      `WITH due_pairs AS (
         SELECT f.id
         FROM friendships f
         WHERE f.chat_erased_at IS NULL
           AND ${ended} < ${eraseLineSql}
       )
       SELECT
         (SELECT count(*)::int FROM due_pairs) AS due_chats,
         (SELECT count(*)::int FROM messages m WHERE m.friendship_id IN (SELECT id FROM due_pairs)) AS due_messages`,
    );
    write(`due_chats=${row?.due_chats ?? 0} due_messages=${row?.due_messages ?? 0}`);
    return 0;
  }

  if (command === "go-on") {
    const before = (await one<{ line: Date }>(pool, "SELECT line FROM erase_line WHERE id = 1"))?.line;
    if (!before) {
      write("status=erase_waits_for_clock reason=missing_line");
      return 1;
    }
    const result = await goOnLine(pool);
    const reason = result.reason ? ` reason=${result.reason}` : "";
    write(`status=${result.status}${reason} before=${before.toISOString()} after=${result.line.toISOString()}`);
    return result.status === "ok" ? 0 : 1;
  }

  write("usage: erase check | dry-run | go-on");
  return 1;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const config = readConfig();
  const pool = new Pool({ connectionString: config.DATABASE_URL, max: 1, connectionTimeoutMillis: 2_500 });
  runEraseCommand(pool, process.argv[2])
    .then((code) => { process.exitCode = code; })
    .catch(() => {
      process.stderr.write("erase_failed\n");
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
