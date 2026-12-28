// T-052 S6b2a: what `erase check` and `erase dry-run` answer. Counts, fixed words and times only: never an id.
import type { Pool, PoolClient } from "pg";

import { isQueryExpiry, one, transact } from "../../db.js";
import { duePairSql, dueProfileSql, lateAccountSql, latePairSql } from "./all-queues.js";
import { callNotExcusedSql, callReadySql, friendCallSql, waitingCallsSql } from "./call-step.js";
import { consentEraseList, consentEraseWorkSql } from "./consent-step.js";
import {
  deletedAtSql, dueForChatEraseSql, dueForProfileEraseSql, dueForRequestEraseSql, endableAccountSql,
  endedForGoodAtSql, eraseLineSql, friendshipsOfSql, lateChatSql, oldHashCountSql,
} from "./ended.js";
import { accountDoneSql, accountEraseWorkSql, bareNowSql } from "./last-step.js";
import { lineAheadSql, lineBehindSql } from "./line.js";
import { ERASE_LATE_HOURS } from "./loop.js";
import { lateRequestSql } from "./request-step.js";

export interface ReportOptions { erasing?: "off" | "chats" | "all"; budgetMs?: number }
export interface EraseReport { lines: string[]; code: number }

/** Each statement, and the whole snapshot, ends after this long in the word `erase_timed_out`. */
const REPORT_BUDGET_MS = 60_000;

// F-T-052-1924: every count, age and clock question of a report that is judged by the time stands in ONE statement, so
// all are judged at its one `statement_timestamp()`, the time that the shared due rules ask.
const NOW = "statement_timestamp()";

/** The report's time, and what it says of the line. */
const CLOCK_COLUMNS = {
  db_now: NOW,
  line: eraseLineSql,
  behind: `(SELECT ${lineBehindSql(NOW)} FROM erase_line WHERE id = 1)`,
  waiting_for_clock: `COALESCE((SELECT ${lineBehindSql(NOW)} OR ${lineAheadSql(NOW)} FROM erase_line WHERE id = 1), true)`,
  would_move_hours: `(SELECT GREATEST(0, EXTRACT(EPOCH FROM ((statement_timestamp() - interval '48 hours') - line)) / 3600.0)::float
    FROM erase_line WHERE id = 1)`,
};
/** Where the loop's next turn puts the line, so that `dry-run` counts all that is due from then on (F-T-052-2041). */
const COUNTED_TO = "(SELECT GREATEST(line, statement_timestamp() - interval '48 hours') FROM erase_line WHERE id = 1)";

interface Counted { n: number; hours: number | null }

/** A bare count as one column of a statement. */
const numberSql = (from: string, where: string) => `(SELECT count(*)::int FROM ${from} WHERE ${where})`;

type DryRunRow = Record<"chats" | "messages" | "requests" | "pairs" | "consent_rows" | "calls" | "participants" | "held"
  | "waiting" | "profiles" | "bare_later" | "finished" | "finished_later", number> & {
  line: Date | null; counted_to: Date; behind: boolean; waiting_for_clock: boolean;
};

/** A count as one column of the statement, with the hours since the earliest `at`. */
const countSql = (from: string, where: string, at = "NULL::timestamptz") => `(SELECT json_build_object('n', count(*),
  'hours', (EXTRACT(EPOCH FROM (statement_timestamp() - min(${at}))) / 3600.0)::float) FROM ${from} WHERE ${where})`;

/** Runs the named expressions as one statement. */
async function oneStatement<T extends object>(db: PoolClient, columns: Record<string, string>): Promise<T> {
  const list = Object.entries(columns).map(([name, expression]) => `${expression} AS ${name}`);
  const row = await one<T>(db, `SELECT ${list.join(", ")}`);
  if (!row) throw new Error("erase_report_no_row");
  return row;
}

const oldestText = (...hours: (number | null)[]): string => {
  const known = hours.filter((value): value is number => typeof value === "number");
  return known.length ? Math.max(...known).toFixed(1) : "none";
};

interface Kind { from: string; due: string; at: string; late?: string }

const PAIRS = "friendships f";
const PAIR_CALLS = "calls c JOIN friendships f ON f.id = c.friendship_id";

const KINDS = {
  chats: {
    from: PAIRS, due: `f.chat_erased_at IS NULL AND ${dueForChatEraseSql("f")}`, at: endedForGoodAtSql("f"),
    late: lateChatSql("f", ERASE_LATE_HOURS),
  },
  requests: {
    from: "friend_requests r", due: dueForRequestEraseSql("r"), at: "r.expires_at", late: lateRequestSql("r"),
  },
  consents: {
    from: PAIRS, due: duePairSql("f", consentEraseWorkSql("f")), at: endedForGoodAtSql("f"),
    late: latePairSql("f", consentEraseWorkSql("f"), ERASE_LATE_HOURS),
  },
  calls: {
    from: PAIR_CALLS, due: duePairSql("f", friendCallSql), at: endedForGoodAtSql("f"),
    late: latePairSql("f", `${friendCallSql} AND ${callNotExcusedSql}`, ERASE_LATE_HOURS),
  },
  profiles: { from: "accounts a", due: dueProfileSql("a"), at: deletedAtSql("a") },
  accounts: {
    from: "accounts a", due: `${endableAccountSql("a")} AND a.erased_at IS NULL AND ${dueForProfileEraseSql("a")}`,
    at: deletedAtSql("a"), late: lateAccountSql("a"),
  },
} satisfies Record<string, Kind>;

type KindName = keyof typeof KINDS;

/** The two counts of every kind, as columns. */
const KIND_COLUMNS = Object.fromEntries(Object.entries<Kind>(KINDS).flatMap(([kind, { from, due, at, late = "false" }]) =>
  [[`${kind}_due`, countSql(from, due, at)], [`${kind}_late`, countSql(from, late, at)]]));

const erasedProfiles = "SELECT id FROM accounts WHERE profile_erased_at IS NOT NULL";
const bareRows = (accounts: string) => `f.id = ANY(ARRAY(${friendshipsOfSql(accounts)}))`;

type CheckRow = Record<`${KindName}_due` | `${KindName}_late`, Counted> & {
  db_now: Date; line: Date | null; waiting_for_clock: boolean; would_move_hours: number | null;
  old_hashes: number; waiting_for_room: number; friendships: Counted;
};

function kindCounts(row: CheckRow, kind: KindName) {
  const due = row[`${kind}_due`], late = row[`${kind}_late`];
  return { due: due.n, late: late.n, oldest: oldestText(due.hours, late.hours) };
}

/** The first line, of the chats: as it was before the other kinds were counted. */
function chatLine(row: CheckRow): string {
  const chats = kindCounts(row, "chats");
  const rest = `due=${chats.due} late=${chats.late} old_hashes=${row.old_hashes}`;
  const oldest = `oldest_hours=${chats.oldest}`;
  return row.line
    ? `clock=${row.db_now.toISOString()} line=${row.line.toISOString()} would_move_hours=${(row.would_move_hours ?? 0).toFixed(1)} ${rest} waiting_for_clock=${row.waiting_for_clock} ${oldest}`
    : `status=erase_waits_for_clock reason=missing_line ${rest} ${oldest}`;
}

async function checkReport(db: PoolClient, erasing: string): Promise<EraseReport> {
  // The days use no time. Read first, they also take the snapshot, ahead of the statement that holds the time.
  const days = await db.query<{ day: string; n: number }>(
    `SELECT to_char((${deletedAtSql("a")} + interval '720 hours') AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day,
       count(*)::int AS n FROM accounts a WHERE ${endableAccountSql("a")} AND a.erased_at IS NULL GROUP BY 1 ORDER BY 1`);
  const row = await oneStatement<CheckRow>(db, {
    ...CLOCK_COLUMNS,
    ...KIND_COLUMNS,
    old_hashes: oldHashCountSql,
    waiting_for_room: `(SELECT count(DISTINCT c.id)::int ${waitingCallsSql()})`,
    friendships: countSql(PAIRS, `${bareRows(erasedProfiles)} AND ${bareNowSql("f")}`),
  });
  const chats = kindCounts(row, "chats");
  const requests = kindCounts(row, "requests"), consents = kindCounts(row, "consents");
  const calls = kindCounts(row, "calls"), profiles = kindCounts(row, "profiles");
  const accounts = kindCounts(row, "accounts");

  // Before `all` is chosen, what only `all` erases is shown and is not a failure.
  const lateInAll = erasing === "all" ? requests.late + consents.late + calls.late : 0;
  const late = !row.line || chats.late + row.old_hashes + accounts.late + lateInAll > 0;
  return {
    code: late ? 1 : 0,
    lines: [
      chatLine(row),
      `erasing=${erasing}`,
      `kind=requests due=${requests.due} late=${requests.late} oldest_hours=${requests.oldest}`,
      `kind=consents due=${consents.due} late=${consents.late} oldest_hours=${consents.oldest}`,
      `kind=calls due=${calls.due} late=${calls.late} waiting_for_room=${row.waiting_for_room} oldest_hours=${calls.oldest}`,
      `kind=profiles due=${profiles.due} oldest_hours=${profiles.oldest}`,
      `kind=friendships due=${row.friendships.n}`,
      `kind=accounts due=${accounts.due} late=${accounts.late} oldest_hours=${accounts.oldest}`,
      ...days.rows.map(({ day, n }) => `account_day=${day} accounts=${n}`),
      `result=${late ? "late" : "ok"}`,
    ],
  };
}

async function dryRunReport(db: PoolClient, erasing: string): Promise<EraseReport> {
  // This count uses no time. Read first, it also takes the snapshot, ahead of the statement that holds the time.
  const { bare } = await oneStatement<{ bare: number }>(db,
    { bare: numberSql(PAIRS, `${bareRows(erasedProfiles)} AND ${bareNowSql("f")}`) });

  const chatPairs = `f.chat_erased_at IS NULL AND ${dueForChatEraseSql("f", COUNTED_TO)}`;
  const consentPairs = duePairSql("f", consentEraseWorkSql("f"), COUNTED_TO);
  // F-T-052-1922: of the calls of due pairs, those that the step takes now, and those it leaves, so that none is silent.
  const ofPairs = (which: string) =>
    `SELECT c.id FROM ${PAIR_CALLS} WHERE ${duePairSql("f", `${friendCallSql} AND ${which}`, COUNTED_TO)}`;
  const going = ofPairs(callReadySql);
  const profileDue = dueProfileSql("a", COUNTED_TO);
  // Rows and accounts that wait for an earlier step: whether each can go is not asked here.
  const erasedOrDue = `${erasedProfiles} UNION SELECT a.id FROM accounts a WHERE ${profileDue}`;

  // F-T-052-1923: one statement, so that where the line is counted to and every count are judged at one time.
  const row = await oneStatement<DryRunRow>(db, {
    line: CLOCK_COLUMNS.line,
    counted_to: COUNTED_TO,
    behind: CLOCK_COLUMNS.behind,
    waiting_for_clock: CLOCK_COLUMNS.waiting_for_clock,
    chats: numberSql(PAIRS, chatPairs),
    messages: numberSql("messages m", `m.friendship_id IN (SELECT f.id FROM friendships f WHERE ${chatPairs})`),
    requests: numberSql("friend_requests r", dueForRequestEraseSql("r", COUNTED_TO)),
    pairs: numberSql(PAIRS, consentPairs),
    consent_rows: consentEraseList.tables.map((table) => numberSql(`${table} t`,
      `t.friendship_id IN (SELECT f.id FROM friendships f WHERE ${consentPairs})`)).join(" + "),
    calls: numberSql("calls c", `c.id IN (${going})`),
    participants: numberSql("call_participants p", `p.call_id IN (${going})`),
    held: numberSql("calls c", `c.id IN (${ofPairs(`NOT (${callReadySql})`)})`),
    waiting: `(SELECT count(DISTINCT c.id)::int ${waitingCallsSql(COUNTED_TO)})`,
    profiles: numberSql("accounts a", profileDue),
    bare_later: numberSql(PAIRS, `${bareRows(erasedOrDue)} AND NOT ${bareNowSql("f")}`),
    finished: numberSql("accounts a", accountDoneSql("a")),
    finished_later: numberSql("accounts a",
      `(${accountEraseWorkSql("a")} AND NOT ${accountDoneSql("a")}) OR (${profileDue})`),
  });
  if (!row.line) return { code: 1, lines: ["status=erase_waits_for_clock reason=missing_line"] };

  // F-T-052-1921: while the loop waits for the clock a turn erases nothing. `go-on` helps only when the clock is ahead,
  // and the counts are then all that is due once it has moved the line, which can take the loop several turns.
  const waits = (reason: string) => `status=erase_waits_for_clock reason=${reason} now=nothing`;
  if (row.behind) return { code: 1, lines: [waits("clock_behind")] };
  return {
    code: row.waiting_for_clock ? 1 : 0,
    lines: [
      ...(row.waiting_for_clock ? [waits("clock_ahead"), "after_go_on:"] : []),
      `due_chats=${row.chats} due_messages=${row.messages}`,
      `line=${row.line.toISOString()} counted_to=${row.counted_to.toISOString()} waiting_for_clock=${row.waiting_for_clock}`,
      `erasing=${erasing}`,
      `kind=requests rows=${row.requests}`,
      `kind=consents pairs=${row.pairs} rows=${row.consent_rows}`,
      `kind=calls calls=${row.calls} participants=${row.participants} held=${row.held} waiting_for_room=${row.waiting}`,
      `kind=profiles accounts=${row.profiles}`,
      `kind=friendships rows=${bare} after_the_others=${row.bare_later}`,
      `kind=finished accounts=${row.finished} after_the_others=${row.finished_later}`,
    ],
  };
}

/** One read-only snapshot, so that the counts agree with each other and nothing can be changed. */
export async function eraseReport(pool: Pool, command: "check" | "dry-run", options: ReportOptions): Promise<EraseReport> {
  const { erasing = "off", budgetMs = REPORT_BUDGET_MS } = options;
  try {
    return await transact(pool, async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      // D-400: one large statement is compiled for longer than it runs. The server's own connections have JIT off too.
      await db.query("SET LOCAL jit = off");
      return command === "check" ? checkReport(db, erasing) : dryRunReport(db, erasing);
    }, { statementTimeoutMs: budgetMs, transactionTimeoutMs: budgetMs });
  } catch (error) {
    const cancelled = typeof error === "object" && error !== null && "code" in error && error.code === "57014";
    if (cancelled || isQueryExpiry(error)) return { code: 1, lines: ["erase_timed_out"] };
    throw error;
  }
}
