// T-052 S7: the model of the erasing job, written from e6-design sections 2 to 6 by a third author, and what watches the job.
// TIME is moved, not waited for: every stored timestamp of the test's own schema (the erase line included) goes back by the
// same amount in one transaction, which to every rule that compares stored times with the database clock is the clock
// going on. Two tables stay: `sessions`, so that living people stay signed in, and `staff_log`, whose triggers hold even in
// replica mode and whose times the job does not read. Redis limits do not move either and are mocked off; the loop's memory
// (queue marks, once-a-minute words) is met by a fresh loop after a big step, the same one after a small.
// NOT COVERED: practice calls, which stay switched off (no practice row is made, and any that appeared would be red).
import type { Pool, PoolClient } from "pg";
import { expect } from "vitest";

// Hours, each a number of the design.
export const H = {
  erase: 48,          // §1: erasing from hour 48
  promise: 72,        // §1: the promise; the 24 h between "are for a job that stood still"
  request: 384,       // §5.4: a request goes 16 days after it was made
  requestLate: 408,   // §1: the same 24 h for a job that stood still
  profile: 672,       // §5: work begins 48 h before the day, measured by the line
  day30: 720,         // §5: due at the earlier of asked and closed, plus 720 hours
  small: 24,          // §4: the sign-in hash after 24 hours, a code a day after its end
  smallLate: 48,      // §1: and 24 h more
  late: 60,           // the design's words in the log: erase_late for "a chat 60 hours after its end"
  accountLate: 696,   // the same sentence: "an account 24 hours before its day"
} as const;

// §6, every table and column: how a row may go (first word), then for each column the only change the job may make.
const VERDICTS: Record<string, string> = {
  accounts: "never keep: id install_id handle lock_seq line_id status created_at closed_at suspended_until status_reason"
    + " install_hash barred_at shell: interests languages bio quiet_hours client_version email_confirmed_at terms_version"
    + " fixed: declared_adult age_assurance receive_calls practice_requests call_settings_revision profile_set"
    + " used: used profiled: profile_erased_at finished: erased_at",
  friendships: "bare keep: id account_a account_b since removed_at stamp: chat_erased_at opener: opener_asked_by"
    + " opener_prompt_id opener_language opener_interest consent: warmed_up_at consent_confirmed_revision_a"
    + " consent_confirmed_revision_b consent_confirmed_value_a consent_confirmed_value_b consent_generation_a"
    + " consent_generation_b consent_write_stamp_a consent_write_stamp_b",
  messages: "chat id friendship_id sender text sent_at",
  consent_ops: "pair friendship_id account_id writer op",
  consent_writers: "pair friendship_id account_id writer high last_off",
  consent_owners: "pair friendship_id account_id own_version write_stamp confirmed_revision confirmed_value generation"
    + " reply_seen_a reply_seen_b",
  consents: "pair friendship_id account_id",
  pair_notice: "pair friendship_id announced_a announced_b",
  calls: "call id friendship_id caller callee state created_at ring_expires_at accepted_at room_ready_at room_retry_at"
    + " room_provisioned_once latest_token_exp_at room_nonce room_sid accept_session_digest kind talk_request_id"
    + " talk_request_expected_status planned_end_at ended_at end_kind",
  call_participants: "call call_id account_id identity",
  friend_requests: "request id sender recipient intro_prompt_id intro_language intro_interest status created_at"
    + " expires_at held",
  invitations: "code code_hash created_at expires_at after_account_id",
  account_erasures: "never account_id asked_at due_at hash: sign_in_hash sign_in_kept_until",
  erase_line: "never id line: line",
  reports: "never id reporter target context category text message_id call_id created_at preserved preserved_at"
    + " retain_until evidence_text evidence_sent_at opened_at closed_at closed_by outcome note bio call_kind call_at"
    + " call_answered call_caller",
  sessions: "never token_hash account_id expires_at",
  blocks: "never blocker target",
  call_kind_restrictions: "never account_id kind restricted_until",
  staff_log: "never n at staff action account_id report_id reason suspended_until",
  call_refs: "never id",
  call_kind_switches: "never kind enabled updated_at",
  consent_era: "never singleton era changed_at",
  schema_migrations: "never filename",
  livekit_sweep_cursor: "never singleton last_room",
  livekit_inbox: "never event_id kind event_created_at state attempts room_name room_sid identity participant_sid"
    + " received_at completed_at work retry_at alerted",
  room_cleanup: "never call_id attempts retry_at created_at alerted stale_sid",
  room_provisioning: "never call_id nonce kind started_at state updated_at released_at attempts alerted",
  // Not in §6 (written at migration 041): no practice here, and no route writes a file yet. Any change is red.
  call_attendance: "never call_id account_id room_sid participant_sid joined_at left_at left_source",
  talk_requests: "never id kind requester recipient language prompt_id status idempotency_key created_at expires_at"
    + " closed_at held",
  files: "never id owner_id kind upload_key digest size made_at removed_at replaced_at taken_down_at",
  file_bytes: "never file_id bytes",
  file_days: "never owner_id kind day n",
  report_copies: "never file_id kind size bytes",
};
const verdicts = new Map(Object.entries(VERDICTS).map(([table, text]) => {
  const [row, ...words] = text.split(" ");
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
  endedFor(friendship: string, hours: number) {
    const ended = this.pairs.get(friendship)?.ended;
    return ended !== undefined && this.v >= ended + hours;
  }
  pairDue(friendship: string) {
    return this.endedFor(friendship, H.erase) && this.pairs.get(friendship)!.ended! < this.line;
  }
  requestDue(id: string) {
    const made = this.requests.get(id);
    return made !== undefined && made + H.request - H.erase < this.line && this.v >= made + H.request;
  }
  profileDue(account: string) {
    const gone = this.deleted.get(account);
    return gone !== undefined && Math.min(this.line + H.erase, this.v) >= gone + H.profile;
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
      [...rows.values()].filter((row) => Object.values(row).some((x) => ids.includes(x as string))).map(() => table));
    if (snap.get("account_erasures")!.get(account)?.sign_in_hash) found.push("account_erasures.sign_in_hash");
    return found;
  }

  private mayGo(table: string, row: Row, next: Snap): boolean {
    const kind = verdicts.get(table)!.row;
    const call = this.calls.get((table === "calls" ? row.id : row.call_id) as string);
    if (kind === "chat" || kind === "pair") return this.pairDue(row.friendship_id as string);
    if (kind === "call") return Boolean(call && !call.held && !call.live && this.pairDue(call.pair));
    if (kind === "request") return this.requestDue(row.id as string);
    if (kind === "code") return this.v >= this.codes.get(row.code_hash as string)!.expires + H.small;
    // §5: the bare row "goes with the first deletion of the two".
    return kind === "bare" && this.pairDue(row.id as string)
      && [row.account_a, row.account_b].some((x) => next.get("accounts")!.get(x as string)!.profile_erased_at !== null);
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
    // §5: "only ever raised", by the pass that deletes a request of theirs.
    if (rule === "used") {
      const order = ["no", "answered", "reached"];
      return order.indexOf(value as string) > order.indexOf(before[column] as string)
        && [...prev.get("friend_requests")!].some(([key, r]) => !next.get("friend_requests")!.has(key)
          && (r.sender === id || r.recipient === id));
    }
    if (rule === "stamp") return before[column] === null && this.pairDue(id)
      && ![...next.get("messages")!.values()].some((m) => m.friendship_id === id);
    if (rule === "opener" || rule === "consent") return empty(value) && this.pairDue(id);
    if (rule === "hash") return value === null && this.v >= this.deleted.get(after.account_id as string)! + H.small;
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
    for (const [table, rows] of prev) {
      for (const [key, before] of rows) {
        const after = next.get(table)!.get(key);
        if (!after) {
          expect(this.mayGo(table, before, next), `${say()} gone too early or must stay: ${table} ${key}`).toBe(true);
          if (table === "friend_requests") {
            const used = [before.sender, before.recipient].map((x) => next.get("accounts")!.get(x as string)!.used);
            expect(used, `${say()} a request went and used was not raised`).not.toContain("no");
          }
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
    const over = (account: unknown) => this.v >= (this.deleted.get(account as string) ?? Infinity) + H.day30;
    for (const [table, rows] of snap) {
      const kind = verdicts.get(table)!.row;
      for (const [key, row] of rows) {
        const what = `${table} ${key}`;
        const call = this.calls.get((table === "calls" ? row.id : row.call_id) as string);
        // §4, §5: may from hour 48 after the end, since the job does one step at a time; due at the promise, hour 72.
        if (kind === "chat" || kind === "pair") {
          const f = row.friendship_id as string;
          must(this.endedFor(f, H.promise), this.pairDue(f), what);
        }
        if (kind === "call" && call && !call.held && !call.live) {
          must(this.endedFor(call.pair, H.promise), this.pairDue(call.pair), what);
        }
        // §5.4: 16 days after it was made; §1: 24 h more.
        if (kind === "request") {
          must(this.v >= this.requests.get(key)! + H.requestLate, this.requestDue(key), what);
        }
        if (kind === "code") {
          const { expires } = this.codes.get(key)!;
          must(this.v >= expires + H.smallLate, this.v >= expires + H.small, what);
        }
        if (table === "account_erasures" && row.sign_in_hash !== null) {
          const asked = this.deleted.get(key)!;
          must(this.v >= asked + H.smallLate, this.v >= asked + H.small, `${what}: the sign-in hash`);
        }
        if (table === "friendships") {
          if (strict && this.endedFor(key, H.promise)) {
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
          const code = [...snap.get("invitations")!.values()].some((c) => c.after_account_id === key);
          const free = row.erased_at === null && !this.held(key) && !code;     // what holds it is not an "either"
          must(over(key) && free, row.profile_erased_at !== null && free, `${what}: erased_at`);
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
    WHERE c.table_schema = current_schema()`)).rows;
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

  /** `seen` is awaited after every COMMIT and after every statement that may write outside a transaction. */
  function watched(of: Pool, seen: () => Promise<void>): Pool {
    const reads = (text: string) => /^\s*SELECT\b/i.test(text) && !/\b(INSERT|UPDATE|DELETE)\b/i.test(text);
    const textOf = (q: unknown) => typeof q === "string" ? q : (q as { text: string }).text;
    const wrap = (db: PoolClient): PoolClient => {
      let open = false;
      return Object.create(db, {
        release: { value: (error?: Error) => db.release(error) },
        query: { writable: true, value: async (...args: [unknown, unknown[]?]) => {
          const text = textOf(args[0]);
          const result = await db.query(...args as [string]);
          if (/^\s*BEGIN\b/i.test(text)) open = true;
          else if (/^\s*(COMMIT|ROLLBACK)\b/i.test(text)) { open = false; await seen(); }
          else if (!open && !reads(text)) await seen();
          return result;
        } },
      });
    };
    return Object.create(of, {
      connect: { value: async () => wrap(await of.connect()) },
      query: { value: async (...args: [unknown, unknown[]?]) => {
        const result = await of.query(...args as [string]);
        if (!reads(textOf(args[0]))) await seen();
        return result;
      } },
    }) as Pool;
  }

  return { snap, move, watched };
}
