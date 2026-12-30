// T-052 S7: the model of the erasing job, written from e6-design sections 2 to 6 by a third author, and what watches the job.
// TIME is moved, not waited for: every stored timestamp of the test's own schema (the erase line included) goes back by the
// same amount in one transaction, which to every rule that compares stored times with the database clock is the clock
// going on. Two tables stay: `sessions`, so that living people stay signed in, and `staff_log`, whose triggers hold even in
// replica mode and whose times the job does not read. Redis limits do not move either and are mocked off; the loop's memory
// (queue marks, once-a-minute words) is met by a fresh loop after a big step, the same one after a small.
// Times that are no stored timestamp do not move either: `livekit_inbox.event_created_at` (a number), `file_days.day` (a
// date) and the `Date.now` in the consent receipts. No erasing rule that is asked here reads them.
// NOT COVERED: practice calls, which stay switched off (no practice row is made, and any that appeared would be red).
// Held by older tests only: a waiting webhook (call-step), a held request (friend-request-end), an account closed with no
// deletion asked (profile-step), its chats (ended), the clock instead of the line (f7-clock, call-, consent-, chat-step).
import type { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { DatabaseError, type Pool, type PoolClient } from "pg";
import { expect } from "vitest";

// Hours, each a number of the design.
export const H = {
  erase: 48,          // §1: erasing from hour 48
  promise: 72,        // §1: the promise; the 24 h between "are for a job that stood still"
  request: 384,       // §5.4: a request goes 16 days after it was made
  requestLate: 408,   // §1: the same 24 h for a job that stood still
  profile: 672,       // §5: work begins 48 h before the day, measured by the line
  day30: 720,         // §5: due at the earlier of asked and closed, plus 720 hours
  small: 24,          // §4, §6: the sign-in hash after 24 hours, a code a day after its end; no extra day, as chats have
  late: 60,           // the design's words in the log: erase_late for "a chat 60 hours after its end"
  accountLate: 696,   // the same sentence: "an account 24 hours before its day"
  linked: 25,         // ledger, F-T-052-906 and 940: a code naming an account holds it once its end is more than this ago
} as const;

// §6, every table and column, in s7-verdicts.json: how a row may go (first word), then for each column the only change
// the job may make. It is data that names columns and decides nothing, kept out of the .ts files that the static guards
// on the one definition of `ended` read. Not in §6 (written at migration 041): call_attendance, talk_requests, files,
// file_bytes, file_days, report_copies: no practice here and no route writes a file yet, so any change is red.
const VERDICTS = JSON.parse(readFileSync(new URL("./s7-verdicts.json", import.meta.url), "utf8")) as
  Record<string, string[]>;
const verdicts = new Map(Object.entries(VERDICTS).map(([table, lines]) => {
  const [row, ...words] = lines.join(" ").split(" ");
  let rule = "keep";
  const columns = new Map<string, string>();
  for (const word of words) if (word.endsWith(":")) rule = word.slice(0, -1); else columns.set(word, rule);
  return [table, { row: row!, columns }];
}));

export type Row = Record<string, unknown>;
export type Snap = Map<string, Map<string, Row>>;
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const empty = (value: unknown) => value === null || value === "" || value === 0 || same(value, []);

/** What the test did and when, in hours of the moved clock: the only source of every expected time. */
export class Model {
  v = 0;
  line = -H.erase;
  deleted = new Map<string, number>();                                    // account → asked or closed
  pairs = new Map<string, { a: string; b: string; ended?: number }>();    // friendship → first end for good
  requests = new Map<string, number>();                                   // request → made
  // held: finished, and only its room work keeps it (§ on rooms). live: never ended at all, which is late, not waiting.
  calls = new Map<string, { pair: string; held?: boolean; live?: boolean }>();
  codes = new Map<string, { expires: number; after: string | null }>();

  /** §3: false when the job has to wait for the clock. */
  moveLine(goOn = false): boolean {
    if (this.line > this.v - 24 || (!goOn && this.v - H.erase - this.line > 24)) return false;
    this.line = Math.max(this.line, this.v - H.erase);
    return true;
  }
  end(friendship: string) { this.pairs.get(friendship)!.ended ??= this.v; }
  endBetween(x: string, y: string) {
    for (const [id, p] of this.pairs) if ([p.a, p.b].sort().join() === [x, y].sort().join()) this.end(id);
  }
  remove(account: string) {
    if (!this.deleted.has(account)) this.deleted.set(account, this.v);
    for (const [id, p] of this.pairs) if (p.a === account || p.b === account) this.end(id);
  }
  // Real seconds pass between the acts, so exactly on an hour both answers are right: the job MAY from it on, MUST after.
  reached(at: number) { return this.v >= at - 1e-6; }
  past(at: number) { return this.v > at + 1e-6; }
  endedFor(friendship: string, hours: number) {
    const ended = this.pairs.get(friendship)?.ended;
    return ended !== undefined && this.reached(ended + hours);
  }
  pairDue(friendship: string) {
    return this.endedFor(friendship, H.erase) && this.pairs.get(friendship)!.ended! <= this.line + 1e-6;
  }
  requestDue(id: string) {
    const made = this.requests.get(id);
    return made !== undefined && made + H.request - H.erase <= this.line + 1e-6 && this.reached(made + H.request);
  }
  profileDue(account: string) {
    const gone = this.deleted.get(account);
    return gone !== undefined && Math.min(this.line + H.erase, this.v) >= gone + H.profile - 1e-6;
  }
  held(account: string) {
    return [...this.calls.values()].some((c) => (c.held || c.live)
      && [this.pairs.get(c.pair)!.a, this.pairs.get(c.pair)!.b].includes(account));
  }

  /** Nothing of the account outside what §6 lets stay. */
  left(account: string, snap: Snap): string[] {
    const stays = ["accounts", "blocks", "reports", "staff_log", "call_kind_restrictions", "account_erasures"];
    const ids = [account, ...[...this.pairs].filter(([, p]) => p.a === account || p.b === account).map(([id]) => id)];
    const found = [...snap].filter(([table]) => !stays.includes(table)).flatMap(([table, rows]) =>
      [...rows.values()].filter((row) => Object.values(row).some((x) => ids.includes(x as string))
        // A linked code still in its time, or just ended, does not hold its account (F-T-052-906, 940).
        && (table !== "invitations" || this.v > this.codes.get(row.code_hash as string)!.expires + H.linked))
        .map(() => table));
    if (snap.get("account_erasures")!.get(account)?.sign_in_hash) found.push("account_erasures.sign_in_hash");
    return found;
  }

  private mayGo(table: string, row: Row, next: Snap): boolean {
    const kind = verdicts.get(table)!.row;
    const call = this.calls.get((table === "calls" ? row.id : row.call_id) as string);
    if (kind === "chat" || kind === "pair") return this.pairDue(row.friendship_id as string);
    if (kind === "call") return Boolean(call && !call.held && !call.live && this.pairDue(call.pair));
    if (kind === "request") return this.requestDue(row.id as string);
    if (kind === "code") return this.reached(this.codes.get(row.code_hash as string)!.expires + H.small);
    // §5: the bare row "goes with the first deletion of the two".
    return kind === "bare" && this.pairDue(row.id as string)
      && [row.account_a, row.account_b].some((x) => next.get("accounts")!.get(x as string)!.profile_erased_at !== null);
  }

  // The accounts whose `used` this commit must leave at its mark: it erased their profile (§5.1) or a request (§5.4).
  private marked(prev: Snap, next: Snap): string[] {
    const requests = [...prev.get("friend_requests")!].filter(([key]) => !next.get("friend_requests")!.has(key))
      .flatMap(([, r]) => [r.sender as string, r.recipient as string]);
    return [...requests, ...[...next.get("accounts")!].filter(([key, row]) =>
      row.profile_erased_at !== null && prev.get("accounts")!.get(key)!.profile_erased_at === null).map(([key]) => key)];
  }
  // The README's "Used", from what the account had before: a saved profile, a request sent, or one it got and accepted
  // (never a held one) is "reached"; one it declined is "answered" unless the account is closed. Never lowered.
  private mark(account: string, prev: Snap): string {
    const marks = ["no", "answered", "reached"];
    const row = prev.get("accounts")!.get(account)!;
    const requests = [...prev.get("friend_requests")!.values()];
    const got = (status: string) => requests.some((r) => r.recipient === account && !r.held && r.status === status);
    const facts = row.profile_set || requests.some((r) => r.sender === account) || got("accepted") ? 2
      : row.status !== "closed" && got("declined") ? 1 : 0;
    return marks[Math.max(marks.indexOf(row.used as string), facts)]!;
  }

  private mayChange(table: string, column: string, before: Row, after: Row, prev: Snap, next: Snap): boolean {
    const rule = verdicts.get(table)!.columns.get(column);
    const value = after[column];
    const id = after.id as string;
    const profiled = before.profile_erased_at === null && after.profile_erased_at !== null;
    if (rule === "shell") return profiled && empty(value);
    if (rule === "fixed") return profiled;
    if (rule === "profiled") return before[column] === null && this.profileDue(id);
    if (rule === "finished") return before[column] === null && after.profile_erased_at !== null && this.profileDue(id)
      && this.left(id, next).length === 0;
    // §5: "only ever raised", to the mark its facts give, by a commit that takes some of those facts away.
    if (rule === "used") return this.marked(prev, next).includes(id) && value === this.mark(id, prev);
    // §4.2: the opener is emptied and the chat stamped by one statement, when no message is left.
    if (rule === "stamp") return before[column] === null && this.pairDue(id)
      && ![...next.get("messages")!.values()].some((m) => m.friendship_id === id)
      && [...verdicts.get(table)!.columns].every(([c, r]) => r !== "opener" || empty(after[c]));
    if (rule === "opener") return empty(value) && this.pairDue(id)
      && before.chat_erased_at === null && after.chat_erased_at !== null;
    if (rule === "consent") return empty(value) && this.pairDue(id);
    if (rule === "hash") return value === null && this.reached(this.deleted.get(after.account_id as string)! + H.small);
    if (rule === "line") return Date.parse(value as string) > Date.parse(before[column] as string)
      && Math.abs(Date.now() - H.erase * 3_600_000 - Date.parse(value as string)) < 300_000;
    return false;
  }

  /** One commit of the job: (a) what stays is unchanged, (b) nothing forbidden is written, (c) nothing goes early. */
  judge(prev: Snap, next: Snap, say: () => string) {
    for (const [table, rows] of next) {
      for (const [key, row] of rows) {
        expect(prev.get(table)!.has(key), `${say()} written: a new row in ${table} ${key} ${JSON.stringify(row)}`).toBe(true);
      }
    }
    for (const account of this.marked(prev, next)) {
      expect(next.get("accounts")!.get(account)!.used, `${say()} used was not raised: ${account}`)
        .toBe(this.mark(account, prev));
    }
    for (const [table, rows] of prev) {
      for (const [key, before] of rows) {
        const after = next.get(table)!.get(key);
        if (!after) {
          expect(this.mayGo(table, before, next), `${say()} gone too early or must stay: ${table} ${key}`).toBe(true);
          continue;
        }
        for (const column of Object.keys(before)) {
          if (same(before[column], after[column])) continue;
          expect(this.mayChange(table, column, before, after, prev, next),
            `${say()} forbidden: ${table}.${column} ${key} ${JSON.stringify([before[column], after[column]])}`
            + (column === "erased_at" ? ` asked at h${this.deleted.get(key)}, still held: ${this.left(key, next).join()}` : ""))
            .toBe(true);
        }
      }
    }
  }

  /** Returns the rows in an "either". After a round that did not wait (`strict`), nothing may be past its end. */
  due(snap: Snap, say: () => string, strict = true): string[] {
    const either: string[] = [];
    const must = (late: boolean, may: boolean, what: string) => {
      if (strict) expect(late, `${say()} still there after its end: ${what}`).toBe(false);
      if (may) either.push(what);
    };
    const over = (account: unknown) => this.past((this.deleted.get(account as string) ?? Infinity) + H.day30);
    const late = (friendship: string) => {
      const ended = this.pairs.get(friendship)?.ended;
      return ended !== undefined && this.past(ended + H.promise);
    };
    for (const [table, rows] of snap) {
      const kind = verdicts.get(table)!.row;
      for (const [key, row] of rows) {
        const what = `${table} ${key}`;
        const call = this.calls.get((table === "calls" ? row.id : row.call_id) as string);
        // §4, §5: may from hour 48 after the end, since the job does one step at a time; due at the promise, hour 72.
        if (kind === "chat" || kind === "pair") {
          const f = row.friendship_id as string;
          must(late(f), this.pairDue(f), what);
        }
        if (kind === "call" && call && !call.held && !call.live) {
          must(late(call.pair), this.pairDue(call.pair), what);
        }
        // §5.4: 16 days after it was made; §1: 24 h more.
        if (kind === "request") {
          must(this.past(this.requests.get(key)! + H.requestLate), this.requestDue(key), what);
        }
        // §4: the small cleaning goes by the clock: gone after the first clean that succeeds after its day.
        if (kind === "code") {
          const { expires } = this.codes.get(key)!;
          must(this.past(expires + H.small), this.reached(expires + H.small), what);
        }
        if (table === "account_erasures" && row.sign_in_hash !== null) {
          const asked = this.deleted.get(key)!;
          must(this.past(asked + H.small), this.reached(asked + H.small), `${what}: the sign-in hash`);
        }
        if (table === "friendships") {
          if (strict && late(key)) {
            const kept = [...verdicts.get(table)!.columns].filter(([c, rule]) =>
              (rule === "opener" || rule === "consent") && !empty(row[c])).map(([c]) => c);
            expect(kept, `${say()} not emptied by hour 72: ${what}`).toEqual([]);
            expect(row.chat_erased_at, `${say()} no chat stamp by hour 72: ${what}`).not.toBeNull();
          }
          // §5.5: the bare row may go once a profile is erased, and is due at day 30 unless a call holds it.
          const held = [...this.calls.values()].some((c) => (c.held || c.live) && c.pair === key);
          must(!held && (over(row.account_a) || over(row.account_b)), !held && this.pairDue(key)
            && [row.account_a, row.account_b].some((x) => snap.get("accounts")!.get(x as string)!.profile_erased_at !== null), what);
        }
        // §5: from 48 h before the day ("measured by the line") to the day itself.
        if (table === "accounts" && this.deleted.has(key)) {
          must(over(key) && row.profile_erased_at === null, this.profileDue(key) && row.profile_erased_at === null, what);
          const ago = [...snap.get("invitations")!.values()].filter((c) => c.after_account_id === key)
            .map((c) => this.v - this.codes.get(c.code_hash as string)!.expires);       // hours since each code's end
          const recent = ago.some((h) => h >= 0 && h <= H.linked);                      // then either, up to H.linked
          const free = row.erased_at === null && !this.held(key) && !ago.some((h) => h > H.linked);
          must(over(key) && free && !recent, row.profile_erased_at !== null && free,    // what holds it is not "either"
            `${what}: erased_at${recent ? ", a code naming it just ended (F-T-052-906, 940)" : ""}`);
        }
      }
    }
    return either;
  }
}

/** The database as whole rows, the clock of the test, and a pool that reports every commit. */
export async function database(pool: Pool) {
  const columns = (await pool.query<{ t: string; c: string; time: boolean }>(`SELECT c.table_name AS t, c.column_name AS c,
    c.data_type LIKE 'timestamp%' AS time FROM information_schema.columns c JOIN information_schema.tables b
    ON b.table_schema = c.table_schema AND b.table_name = c.table_name AND b.table_type = 'BASE TABLE'
    WHERE c.table_schema = current_schema() AND c.table_name <> 's7_journal'`)).rows;
  const listed = [...verdicts].flatMap(([t, v]) => [...v.columns.keys()].map((c) => `${t}.${c}`)).sort();
  expect(columns.map(({ t, c }) => `${t}.${c}`).sort(), "a table or column without a verdict (or a verdict without one)")
    .toEqual(listed);
  const tables = [...verdicts.keys()];
  const keys = new Map((await pool.query<{ t: string; k: string[] }>(`SELECT c.relname AS t,
    array_agg(a.attname::text ORDER BY a.attnum) AS k FROM pg_index i JOIN pg_class c ON c.oid = i.indrelid
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum = ANY(i.indkey)
    WHERE i.indisprimary AND c.relnamespace = current_schema()::regnamespace GROUP BY 1`)).rows.map((r) => [r.t, r.k]));
  const all = tables.map((t) => `SELECT '${t}' AS t, to_jsonb(x) AS r FROM ${t} x`).join(" UNION ALL ");

  async function snap(db: Pool | PoolClient = pool): Promise<Snap> {
    const found: Snap = new Map(tables.map((t) => [t, new Map()]));
    for (const { t, r } of (await db.query<{ t: string; r: Row }>(all)).rows) {
      found.get(t)!.set((keys.get(t) ?? ["filename"]).map((k) => String(r[k])).join(" "), r);
    }
    return found;
  }

  /** The one place that moves time: the clock goes on by `hours` (back, if negative). */
  async function move(hours: number) {
    const timed = new Map<string, string[]>();
    for (const { t, c, time } of columns) {
      if (time && t !== "sessions" && t !== "staff_log") timed.set(t, [...timed.get(t) ?? [], c]);
    }
    const rest = (s: Snap) => [...s].map(([t, rows]) => [t, [...rows].map(([key, row]) =>
      [key, Object.entries(row).filter(([c]) => !timed.get(t)?.includes(c))]).sort()]);
    const db = await pool.connect();
    try {
      await db.query("BEGIN");
      await db.query("SET LOCAL session_replication_role = replica");
      await db.query("SET LOCAL s7.moving = 'on'");   // the journal's one exemption
      const before = await snap(db);
      for (const [table, names] of timed) {
        await db.query(`UPDATE ${table} SET ${names.map((c) => `${c} = ${c} - make_interval(secs => $1)`).join(", ")}`,
          [hours * 3600]);
      }
      expect(rest(await snap(db)), "moving time changed something that is not a time").toEqual(rest(before));
      await db.query("COMMIT");
    } finally {
      await db.query("ROLLBACK");
      db.release();
    }
  }

  /** `seen` is awaited after every statement that leaves its connection idle, as the server says, and after a commit
   *  inside a chain; a function a SELECT calls can write too. With a word it says that something went by that cannot be
   *  followed, and the test has to stop. Nothing is read from the text of the SQL.
   *  A second query on a busy connection is such a thing: what `ask` reads of the status would be stale. */
  function watched(of: Pool, seen: (blind?: string) => Promise<void>): Pool {
    const blind = (what: string) => () => seen(`the watcher cannot follow: ${what}`);
    const quiet = async () => {};
    /** One query of a client: its answer or its error, and the look that is then owed. */
    async function ask(db: PoolClient, args: [string, unknown[]?]) {
      const wire = (db as unknown as { connection: EventEmitter }).connection;
      const status = () => (db as unknown as { getTransactionStatus(): string }).getTransactionStatus();
      const tags: string[] = [];
      const tag = (done: { text: string }) => void tags.push(done.text.split(" ")[0]!);
      wire.on("commandComplete", tag);
      // Listened for before the query: the server's "ready" can arrive in the same packet as its error.
      let ready: (alive: boolean) => void = () => {};
      const settled = new Promise<boolean>((resolve) => { ready = resolve; });
      const yes = () => ready(true), no = () => ready(false);
      wire.once("readyForQuery", yes).once("end", no).once("error", no);
      const sentIn = status();
      try {
        const result = await db.query(...args);
        const owed = tags.length > 1 ? blind("several statements in one query")
          : tags[0] === "DO" || tags[0] === "CALL" ? blind("a DO or CALL, which can commit inside")
          : status() === "I" || tags[0] === "COMMIT" ? () => seen() : quiet;
        return { result, owed, failed: false as const };
      } catch (error) {
        let lost: string | undefined;
        if (!(error instanceof DatabaseError) || error.severity === "FATAL" || error.severity === "PANIC") {
          lost = "a query's answer is lost";
        } else if (tags.length > 0) lost = "an error after a statement of the same query";
        else if (!await settled) lost = "the connection ended after an error";
        // Sent while idle, it may have committed before it failed (a DO); inside a transaction nothing can.
        else if (sentIn === "I") lost = "an error outside a transaction, which can hide a commit";
        const owed = lost ? blind(lost) : status() === "I" ? () => seen() : quiet;
        return { error: error as Error, owed, failed: true as const };
      } finally {
        wire.off("commandComplete", tag).off("readyForQuery", yes).off("end", no).off("error", no);
      }
    }
    const answer = async (asked: Awaited<ReturnType<typeof ask>>) => {
      await asked.owed();
      if (asked.failed) throw asked.error;
      return asked.result;
    };
    const busy = new WeakMap<PoolClient, number>();   // real connections: the calls whose answer is not given back
    async function alone<T>(db: PoolClient, run: () => Promise<T>): Promise<T> {
      const others = busy.get(db) ?? 0;
      busy.set(db, others + 1);
      try {
        if (others) await blind("a second query on a connection while the first still runs")();
        return await run();
      } finally {
        const left = busy.get(db)! - 1;
        if (left) busy.set(db, left);
        else busy.delete(db);
      }
    }
    const wrap = (db: PoolClient): PoolClient => Object.create(db, {
      release: { value: (error?: Error) => db.release(error) },
      query: { writable: true, value: (...args: [string, unknown[]?]) =>
        alone(db, async () => answer(await ask(db, args))) },
    });
    return Object.create(of, {
      connect: { value: async () => wrap(await of.connect()) },
      query: { value: async (...args: [string, unknown[]?]) => {
        const db = await of.connect();
        return alone(db, async () => {
          const asked = await ask(db, args);
          db.release(asked.failed ? asked.error : undefined);
          return answer(asked);
        });
      } },
    }) as Pool;
  }

  return { snap, move, watched };
}
