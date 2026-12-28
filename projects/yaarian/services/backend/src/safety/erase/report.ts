// T-052 S6b2a: what `erase check` and `erase dry-run` answer. Counts, fixed words and times only: never an id.
import type { Pool, PoolClient } from "pg";

import { isQueryExpiry, one, transact } from "../../db.js";
import { duePairSql, dueProfileSql, lateAccountSql, latePairSql } from "./all-queues.js";
import { callFreeSql, friendCallSql, waitingCallsSql } from "./call-step.js";
import { consentEraseList, consentEraseWorkSql } from "./consent-step.js";
import {
  deletedAtSql, dueForChatEraseSql, dueForProfileEraseSql, dueForRequestEraseSql, endableAccountSql,
  endedForGoodAtSql, friendshipsOfSql, lateChatSql, oldHashCountSql,
} from "./ended.js";
import { accountDoneSql, accountEraseWorkSql, bareNowSql } from "./last-step.js";
import { ERASE_LATE_HOURS } from "./loop.js";
import { lateRequestSql } from "./request-step.js";

export interface ReportOptions { erasing?: "off" | "chats" | "all"; budgetMs?: number }
export interface EraseReport { lines: string[]; code: number }

/** Each statement, and the whole snapshot, ends after this long in the word `erase_timed_out`. */
const REPORT_BUDGET_MS = 60_000;

const waitsForClockSql = (now: string) =>
  `line > (${now} - interval '24 hours') OR (${now} - interval '48 hours') - line > interval '24 hours'`;
/** Where the loop's next turn puts the line, so that `dry-run` counts what that turn finds. */
const COUNTED_TO = "(SELECT GREATEST(line, statement_timestamp() - interval '48 hours') FROM erase_line WHERE id = 1)";

interface Counted { n: number; hours: number | null }

async function count(db: PoolClient, from: string, where: string, at = "NULL::timestamptz"): Promise<Counted> {
  const row = await one<Counted>(db, `SELECT count(*)::int AS n,
    (EXTRACT(EPOCH FROM (clock_timestamp() - min(${at}))) / 3600.0)::float AS hours FROM ${from} WHERE ${where}`);
  if (!row) throw new Error("erase_report_no_row");
  return row;
}

const oldestText = (...hours: (number | null | undefined)[]): string => {
  const known = hours.filter((value): value is number => typeof value === "number");
  return known.length ? Math.max(...known).toFixed(1) : "none";
};

interface Kind { from: string; due: string; at: string; late?: string }

async function kindCounts(db: PoolClient, { from, due, at, late }: Kind) {
  const dueNow = await count(db, from, due, at);
  const lateNow = late === undefined ? undefined : await count(db, from, late, at);
  const oldest = oldestText(dueNow.hours, lateNow?.hours);
  return { due: dueNow.n, late: lateNow?.n ?? 0, oldest };
}

const PAIRS = "friendships f";
const PAIR_CALLS = "calls c JOIN friendships f ON f.id = c.friendship_id";

const KINDS = {
  requests: {
    from: "friend_requests r", due: dueForRequestEraseSql("r"), at: "r.expires_at", late: lateRequestSql("r"),
  },
  consents: {
    from: PAIRS, due: duePairSql("f", consentEraseWorkSql("f")), at: endedForGoodAtSql("f"),
    late: latePairSql("f", consentEraseWorkSql("f"), ERASE_LATE_HOURS),
  },
  calls: {
    from: PAIR_CALLS, due: duePairSql("f", friendCallSql), at: endedForGoodAtSql("f"),
    late: latePairSql("f", `${friendCallSql} AND ${callFreeSql}`, ERASE_LATE_HOURS),
  },
  profiles: { from: "accounts a", due: dueProfileSql("a"), at: deletedAtSql("a") },
  accounts: {
    from: "accounts a", due: `${endableAccountSql("a")} AND a.erased_at IS NULL AND ${dueForProfileEraseSql("a")}`,
    at: deletedAtSql("a"), late: lateAccountSql("a"),
  },
} satisfies Record<string, Kind>;

const erasedProfiles = "SELECT id FROM accounts WHERE profile_erased_at IS NOT NULL";
const bareRows = (accounts: string) => `f.id = ANY(ARRAY(${friendshipsOfSql(accounts)}))`;

interface CheckRow {
  db_now: Date; line: Date | null; waiting_for_clock: boolean; would_move_hours: number | null;
  due: number; late: number; old_hashes: number; oldest_hours: number | null;
}

/** The first line, of the chats: as it was before the other kinds were counted. */
async function chatCheck(db: PoolClient): Promise<{ row: CheckRow; text: string }> {
  const ended = endedForGoodAtSql("f");
  const row = await one<CheckRow>(db,
    `WITH state AS (SELECT line, clock_timestamp() AS now FROM erase_line WHERE id = 1),
     pending AS (SELECT ${ended} AS ended_at, ${dueForChatEraseSql("f")} AS is_due, ${lateChatSql("f", ERASE_LATE_HOURS)} AS is_late
       FROM friendships f WHERE f.chat_erased_at IS NULL AND ${ended} IS NOT NULL)
     SELECT clock_timestamp() AS db_now,
       (SELECT line FROM state) AS line,
       COALESCE((SELECT ${waitsForClockSql("now")} FROM state), true) AS waiting_for_clock,
       (SELECT GREATEST(0, EXTRACT(EPOCH FROM ((now - interval '48 hours') - line)) / 3600.0)::float FROM state) AS would_move_hours,
       (SELECT count(*)::int FROM pending WHERE is_due) AS due,
       (SELECT count(*)::int FROM pending WHERE is_late) AS late,
       ${oldHashCountSql} AS old_hashes,
       (SELECT (EXTRACT(EPOCH FROM (clock_timestamp() - min(ended_at))) / 3600.0)::float
          FROM pending WHERE is_due OR is_late) AS oldest_hours`);
  if (!row) throw new Error("erase_report_no_row");
  const rest = `due=${row.due} late=${row.late} old_hashes=${row.old_hashes}`;
  const oldest = `oldest_hours=${oldestText(row.oldest_hours)}`;
  const text = row.line
    ? `clock=${row.db_now.toISOString()} line=${row.line.toISOString()} would_move_hours=${(row.would_move_hours ?? 0).toFixed(1)} ${rest} waiting_for_clock=${row.waiting_for_clock} ${oldest}`
    : `status=erase_waits_for_clock reason=missing_line ${rest} ${oldest}`;
  return { row, text };
}

async function checkReport(db: PoolClient, erasing: string): Promise<EraseReport> {
  const chats = await chatCheck(db);
  const requests = await kindCounts(db, KINDS.requests);
  const consents = await kindCounts(db, KINDS.consents);
  const calls = await kindCounts(db, KINDS.calls);
  const waiting = await one<{ n: number }>(db, `SELECT count(DISTINCT c.id)::int AS n ${waitingCallsSql()}`);
  const profiles = await kindCounts(db, KINDS.profiles);
  const friendships = await count(db, PAIRS, `${bareRows(erasedProfiles)} AND ${bareNowSql("f")}`);
  const accounts = await kindCounts(db, KINDS.accounts);
  const days = await db.query<{ day: string; n: number }>(
    `SELECT to_char((${deletedAtSql("a")} + interval '720 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
       count(*)::int AS n FROM accounts a WHERE ${endableAccountSql("a")} AND a.erased_at IS NULL GROUP BY 1 ORDER BY 1`);

  // Before `all` is chosen, what only `all` erases is shown and is not a failure.
  const lateInAll = erasing === "all" ? requests.late + consents.late + calls.late : 0;
  const late = !chats.row.line || chats.row.late + chats.row.old_hashes + accounts.late + lateInAll > 0;
  return {
    code: late ? 1 : 0,
    lines: [
      chats.text,
      `erasing=${erasing}`,
      `kind=requests due=${requests.due} late=${requests.late} oldest_hours=${requests.oldest}`,
      `kind=consents due=${consents.due} late=${consents.late} oldest_hours=${consents.oldest}`,
      `kind=calls due=${calls.due} late=${calls.late} waiting_for_room=${waiting?.n ?? 0} oldest_hours=${calls.oldest}`,
      `kind=profiles due=${profiles.due} oldest_hours=${profiles.oldest}`,
      `kind=friendships due=${friendships.n}`,
      `kind=accounts due=${accounts.due} late=${accounts.late} oldest_hours=${accounts.oldest}`,
      ...days.rows.map(({ day, n }) => `account_day=${day} accounts=${n}`),
      `result=${late ? "late" : "ok"}`,
    ],
  };
}

async function dryRunReport(db: PoolClient, erasing: string): Promise<EraseReport> {
  const state = await one<{ line: Date; counted_to: Date; waiting_for_clock: boolean }>(db,
    `SELECT line, GREATEST(line, statement_timestamp() - interval '48 hours') AS counted_to,
       (${waitsForClockSql("clock_timestamp()")}) AS waiting_for_clock FROM erase_line WHERE id = 1`);
  if (!state) return { code: 1, lines: ["status=erase_waits_for_clock reason=missing_line"] };
  const rows = async (from: string, where: string) => (await count(db, from, where)).n;

  const chatPairs = `f.chat_erased_at IS NULL AND ${dueForChatEraseSql("f", COUNTED_TO)}`;
  const chats = await rows(PAIRS, chatPairs);
  const messages = await rows("messages m", `m.friendship_id IN (SELECT f.id FROM friendships f WHERE ${chatPairs})`);
  const requests = await rows("friend_requests r", dueForRequestEraseSql("r", COUNTED_TO));
  const consentPairs = duePairSql("f", consentEraseWorkSql("f"), COUNTED_TO);
  const pairs = await rows(PAIRS, consentPairs);
  let consentRows = 0;
  for (const table of consentEraseList.tables) {
    consentRows += await rows(`${table} t`, `t.friendship_id IN (SELECT f.id FROM friendships f WHERE ${consentPairs})`);
  }
  // The calls of due pairs that no room holds: those the loop takes. A held one has a count of its own.
  const held = `SELECT c.id ${waitingCallsSql(COUNTED_TO)}`;
  const going = `SELECT c.id FROM ${PAIR_CALLS} WHERE ${duePairSql("f", friendCallSql, COUNTED_TO)} AND c.id NOT IN (${held})`;
  const calls = await rows("calls c", `c.id IN (${going})`);
  const participants = await rows("call_participants p", `p.call_id IN (${going})`);
  const waiting = await one<{ n: number }>(db, `SELECT count(DISTINCT c.id)::int AS n ${waitingCallsSql(COUNTED_TO)}`);
  const profileDue = dueProfileSql("a", COUNTED_TO);
  const profiles = await rows("accounts a", profileDue);
  const bare = await rows(PAIRS, `${bareRows(erasedProfiles)} AND ${bareNowSql("f")}`);
  // Rows and accounts that wait for an earlier step: whether each can go is not asked here.
  const erasedOrDue = `${erasedProfiles} UNION SELECT a.id FROM accounts a WHERE ${profileDue}`;
  const bareLater = await rows(PAIRS, `${bareRows(erasedOrDue)} AND NOT ${bareNowSql("f")}`);
  const finished = await rows("accounts a", accountDoneSql("a"));
  const finishedLater = await rows("accounts a",
    `(${accountEraseWorkSql("a")} AND NOT ${accountDoneSql("a")}) OR (${profileDue})`);

  return {
    code: 0,
    lines: [
      `due_chats=${chats} due_messages=${messages}`,
      `line=${state.line.toISOString()} counted_to=${state.counted_to.toISOString()} waiting_for_clock=${state.waiting_for_clock}`,
      `erasing=${erasing}`,
      `kind=requests rows=${requests}`,
      `kind=consents pairs=${pairs} rows=${consentRows}`,
      `kind=calls calls=${calls} participants=${participants} waiting_for_room=${waiting?.n ?? 0}`,
      `kind=profiles accounts=${profiles}`,
      `kind=friendships rows=${bare} after_the_others=${bareLater}`,
      `kind=finished accounts=${finished} after_the_others=${finishedLater}`,
    ],
  };
}

/** One read-only snapshot, so that the counts agree with each other and nothing can be changed. */
export async function eraseReport(pool: Pool, command: "check" | "dry-run", options: ReportOptions): Promise<EraseReport> {
  const { erasing = "off", budgetMs = REPORT_BUDGET_MS } = options;
  try {
    return await transact(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      return command === "check" ? checkReport(db, erasing) : dryRunReport(db, erasing);
    }, { statementTimeoutMs: budgetMs, transactionTimeoutMs: budgetMs });
  } catch (error) {
    const cancelled = typeof error === "object" && error !== null && "code" in error && error.code === "57014";
    if (cancelled || isQueryExpiry(error)) return { code: 1, lines: ["erase_timed_out"] };
    throw error;
  }
}
