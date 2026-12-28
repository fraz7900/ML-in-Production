// T-052 F6/F6b: operator CLI for the erasing job (`node dist/safety/erase/main.js check|dry-run|go-on [--yes]`).
// Prints ONLY counts, status words, and timestamps — never a handle, message text, or account/friendship id.
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

import { readConfig } from "../../config.js";
import { one } from "../../db.js";
import { dueForChatEraseSql, endedForGoodAtSql } from "./ended.js";
import { goOnLine } from "./line.js";
import { ERASE_LATE_HOURS } from "./loop.js";

const USAGE = "usage: erase check | dry-run | go-on [--yes]";
const STARTUP_WORDS = new Set(["erasing_all_not_built", "erasing_setting_required", "deploy_env_required"]);

interface CheckRow {
  db_now: Date;
  line: Date | null;
  waiting_for_clock: boolean;
  would_move_hours: number | null;
  due: number;
  late: number;
  old_hashes: number;
  oldest_hours: number | null;
}

interface PreviewRow {
  db_now: Date;
  line: Date | null;
  would_move_hours: number | null;
}

export type ParsedEraseArgs =
  | { ok: true; command: "check" | "dry-run" }
  | { ok: true; command: "go-on"; yes: boolean }
  | { ok: false };

export function parseEraseArgs(args: readonly string[]): ParsedEraseArgs {
  if (args.length === 1 && (args[0] === "check" || args[0] === "dry-run")) {
    return { ok: true, command: args[0] };
  }
  if (args[0] === "go-on" && (args.length === 1 || (args.length === 2 && args[1] === "--yes"))) {
    return { ok: true, command: "go-on", yes: args[1] === "--yes" };
  }
  return { ok: false };
}

export async function runEraseCommand(
  pool: Pool,
  args: readonly string[],
  write: (line: string) => void = (line) => process.stdout.write(`${line}\n`),
): Promise<number> {
  const parsed = parseEraseArgs(args);
  if (!parsed.ok) {
    write(USAGE);
    return 1;
  }

  const ended = endedForGoodAtSql("f");

  if (parsed.command === "check") {
    const row = await one<CheckRow>(
      pool,
      `WITH state AS (
         SELECT line, clock_timestamp() AS now FROM erase_line WHERE id = 1
       ),
       clock_now AS (SELECT clock_timestamp() AS now),
       pending AS (
         SELECT ${ended} AS ended_at, ${dueForChatEraseSql("f")} AS is_due
         FROM friendships f
         WHERE f.chat_erased_at IS NULL
           AND ${ended} IS NOT NULL
       )
       SELECT
         (SELECT now FROM clock_now) AS db_now,
         (SELECT line FROM state) AS line,
         COALESCE((SELECT line > (now - interval '24 hours') OR (now - interval '48 hours') - line > interval '24 hours' FROM state), true) AS waiting_for_clock,
         (SELECT GREATEST(0, EXTRACT(EPOCH FROM ((now - interval '48 hours') - line)) / 3600.0)::float FROM state) AS would_move_hours,
         (SELECT count(*)::int FROM pending WHERE is_due) AS due,
         (SELECT count(*)::int FROM pending WHERE ended_at < (SELECT now FROM clock_now) - interval '${ERASE_LATE_HOURS} hours') AS late,
         (SELECT count(*)::int FROM account_erasures WHERE sign_in_hash IS NOT NULL AND sign_in_kept_until < (SELECT now FROM clock_now) - interval '1 hour') AS old_hashes,
         (SELECT (EXTRACT(EPOCH FROM ((SELECT now FROM clock_now) - min(ended_at))) / 3600.0)::float
          FROM pending WHERE is_due OR ended_at < (SELECT now FROM clock_now) - interval '${ERASE_LATE_HOURS} hours') AS oldest_hours`,
    );
    const due = row?.due ?? 0;
    const late = row?.late ?? 0;
    const oldHashes = row?.old_hashes ?? 0;
    const oldest = row?.oldest_hours === null || row?.oldest_hours === undefined ? "none" : row.oldest_hours.toFixed(1);
    if (!row?.line) {
      write(`status=erase_waits_for_clock reason=missing_line due=${due} late=${late} old_hashes=${oldHashes} oldest_hours=${oldest}`);
      return 1;
    }
    const move = (row.would_move_hours ?? 0).toFixed(1);
    write(`clock=${row.db_now.toISOString()} line=${row.line.toISOString()} would_move_hours=${move} due=${due} late=${late} old_hashes=${oldHashes} waiting_for_clock=${row.waiting_for_clock} oldest_hours=${oldest}`);
    return late > 0 || oldHashes > 0 ? 1 : 0;
  }

  if (parsed.command === "dry-run") {
    const row = await one<{ due_chats: number; due_messages: number }>(
      pool,
      `WITH due_pairs AS (
         SELECT f.id
         FROM friendships f
         WHERE f.chat_erased_at IS NULL
           AND ${dueForChatEraseSql("f")}
       )
       SELECT
         (SELECT count(*)::int FROM due_pairs) AS due_chats,
         (SELECT count(*)::int FROM messages m WHERE m.friendship_id IN (SELECT id FROM due_pairs)) AS due_messages`,
    );
    write(`due_chats=${row?.due_chats ?? 0} due_messages=${row?.due_messages ?? 0}`);
    return 0;
  }

  if (parsed.command !== "go-on") return 1;
  // go-on: preview clock, line, and how far it would move; only move with --yes.
  const preview = await one<PreviewRow>(
    pool,
    `SELECT
       clock_timestamp() AS db_now,
       (SELECT line FROM erase_line WHERE id = 1) AS line,
       (SELECT GREATEST(0, EXTRACT(EPOCH FROM ((clock_timestamp() - interval '48 hours') - line)) / 3600.0)::float FROM erase_line WHERE id = 1) AS would_move_hours`,
  );
  if (!preview?.line) {
    write("status=erase_waits_for_clock reason=missing_line");
    return 1;
  }
  const move = (preview.would_move_hours ?? 0).toFixed(1);
  if (!parsed.yes) {
    write(`status=preview clock=${preview.db_now.toISOString()} line=${preview.line.toISOString()} would_move_hours=${move} hint=pass --yes to move`);
    return 0;
  }
  const result = await goOnLine(pool);
  const reason = result.reason ? ` reason=${result.reason}` : "";
  write(`status=${result.status}${reason} before=${preview.line.toISOString()} after=${result.line.toISOString()} would_move_hours=${move}`);
  return result.status === "ok" ? 0 : 1;
}

function isMainModule(): boolean {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

function configErrorWord(error: unknown): string {
  const code = typeof error === "object" && error !== null && "startupCode" in error ? String(error.startupCode) : "";
  return STARTUP_WORDS.has(code) ? code : "settings_invalid";
}

if (isMainModule()) {
  const args = process.argv.slice(2);
  if (!parseEraseArgs(args).ok) {
    process.stdout.write(`${USAGE}\n`);
    process.exit(1);
  }
  let config;
  try {
    if (process.env.DEPLOY_ENV === undefined) {
      throw Object.assign(new Error(), { startupCode: "deploy_env_required" });
    }
    config = readConfig();
    if (config.erasingSettingMissing) throw Object.assign(new Error(), { startupCode: "erasing_setting_required" });
  } catch (error) {
    process.stderr.write(`${configErrorWord(error)}\n`);
    process.exit(1);
  }
  const pool = new Pool({ connectionString: config.DATABASE_URL, max: 1, connectionTimeoutMillis: 2_500 });
  runEraseCommand(pool, args)
    .then((code) => { process.exitCode = code; })
    .catch(() => {
      process.stderr.write("erase_failed\n");
      process.exitCode = 1;
    })
    .finally(() => pool.end());
}
