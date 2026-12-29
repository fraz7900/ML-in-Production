import { readdir, readFile } from "node:fs/promises";
import { Client, type Pool, type PoolClient, type QueryConfig, type QueryResultRow } from "pg";

import { HttpError } from "./http.js";

export type Db = Pool | PoolClient;
export interface AppPools {
  foreground: Pool;
  maintenance: Pool;
  delivery: Pool;
  preAuth: Pool;
  files?: Pool; // only while the file store is on (T-056); the key is left out otherwise
}

// Must exceed the longest legitimate row-lock hold in the backend: T-016 cleanRoom holds a call row across up to five
// 2 s LiveKit calls, and every lockCall waiter queues behind it (D-141, F-T-019-1541). The join path sets its own caps.
export const DEFAULT_STATEMENT_TIMEOUT_MS = 12_000;
export const CLIENT_EXPIRY_MARGIN_MS = 500;
export const POOL_CHECKOUT_TIMEOUT_MS = 2_500;
const QUERY_EXPIRY_MESSAGE = "Query read timeout";
const CONNECTION_LOST_SQLSTATES = new Set(["57P01", "57P02", "57P03"]);

/**
 * True for PostgreSQL fatal connection states (57P01-03, class 08).
 * Socket errors without a SQLSTATE already set `_queryable = false` in pg (client.js:420), so pg-pool._release
 * (index.js:392) discards them on its own without forcing a discard here.
 */
export function isConnectionLost(error: unknown): boolean {
  if (typeof error !== "object" || error === null || !("code" in error) || typeof error.code !== "string") return false;
  return CONNECTION_LOST_SQLSTATES.has(error.code) || error.code.startsWith("08");
}

export async function one<T extends QueryResultRow>(db: Db, sql: string, args: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, args)).rows[0];
}

export interface CommitHooks<T> {
  beforeCommit?(result: T | undefined): void;
  afterCommit?(result: T | undefined): void;
  statementTimeoutMs?: number;
  // Opt-in shared monotonic deadline for the whole transaction including COMMIT (T-052 F6c, F-T-052-578).
  transactionTimeoutMs?: number;
}

const statementCaps = new WeakMap<PoolClient, number>();

export async function setStatementTimeout(db: PoolClient, ms: number): Promise<void> {
  const previous = statementCaps.get(db) ?? DEFAULT_STATEMENT_TIMEOUT_MS;
  statementCaps.set(db, ms);
  try {
    await db.query(`SET LOCAL statement_timeout = ${ms}`);
  } catch (error) {
    statementCaps.set(db, previous);
    throw error;
  }
}

export function isQueryExpiry(error: unknown): error is Error {
  // pg emits this client-side error without a SQLSTATE.
  return error instanceof Error && error.message === QUERY_EXPIRY_MESSAGE && !("code" in error);
}

// pg's own query_timeout does this for a pg Client. Any other client (a pool wrapper, a test double) gets the same
// bound here, with the same error, so R13 never depends on the client's class (F-T-019-1564).
function expireAfter<R>(pending: Promise<R>, ms: number): Promise<R> {
  return new Promise<R>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(QUERY_EXPIRY_MESSAGE)), ms);
    pending.then((value) => { clearTimeout(timer); resolve(value); }, (error: unknown) => { clearTimeout(timer); reject(error); });
  });
}

// Which client objects a transaction is running on: transact and transactWithin (budget.ts) say so, without a question to
// the database. A property, so that a wrapper round such a client has it too. Not listed, so a copy of the client's
// properties does not take it; one shared holder, so what did take it ends with the transaction (F-T-052-99).
const RUNNING = Symbol("transaction running");
type Mark = { running: boolean };
const markOf = (client: PoolClient) => Reflect.get(client, RUNNING) as Mark | undefined;
export async function whileRunning<T>(client: PoolClient, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const mark: Mark = { running: true };
  Object.defineProperty(client, RUNNING, { value: mark, configurable: true });
  try {
    return await operation(client);
  } finally {
    mark.running = false;
  }
}

export async function transact<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>,
  hooks?: CommitHooks<T>): Promise<T> {
  const client = await pool.connect();
  const isPgClient: boolean = client instanceof Client;
  const deadline = hooks?.transactionTimeoutMs !== undefined
    ? performance.now() + hooks.transactionTimeoutMs : undefined;
  const remainingMs = () => deadline === undefined ? undefined : Math.max(0, Math.floor(deadline - performance.now()));
  let expiry: Error | undefined;
  let discard: Error | true | undefined;
  let inCommitCheck = false;
  const markDiscard = (error: unknown) => { discard ??= error instanceof Error ? error : true; };
  const expireNow = (error = new Error(QUERY_EXPIRY_MESSAGE)): never => {
    expiry = error;
    client.release(error);
    throw error;
  };
  const rollbackBeforeCommit = async () => {
    try {
      await runRaw({ text: "ROLLBACK" }, CLIENT_EXPIRY_MARGIN_MS);
    } catch (rbError) {
      markDiscard(rbError);
    }
  };
  const CONTROL_SQL = /^\s*(?:BEGIN|COMMIT|ROLLBACK|SET\s+LOCAL)\b/i;
  const runRaw = (config: QueryConfig, timeoutMs: number) => {
    const bounded = { ...config, query_timeout: timeoutMs };
    return isPgClient ? client.query(bounded)
      : expireAfter(client.query(config.text, config.values), timeoutMs);
  };
  async function query(request: string | QueryConfig, values?: unknown[]) {
    if (expiry) throw expiry;
    let rem = remainingMs();
    if (rem !== undefined && rem <= 0) expireNow();
    const cap = statementCaps.get(db) ?? DEFAULT_STATEMENT_TIMEOUT_MS;
    const config = typeof request === "string" ? { text: request, ...(values && { values }) } : request;
    const isControl = CONTROL_SQL.test(config.text);
    let effectiveCap = cap;
    if (rem !== undefined && !isControl) {
      effectiveCap = Math.min(cap, rem);
      try {
        await runRaw({ text: `SET LOCAL statement_timeout = ${effectiveCap}` }, rem + CLIENT_EXPIRY_MARGIN_MS);
      } catch (error) {
        if (isQueryExpiry(error)) expireNow(error);
        if (isConnectionLost(error)) markDiscard(error);
        throw error;
      }
      rem = remainingMs();
      if (rem !== undefined && rem <= 0) {
        if (inCommitCheck) await rollbackBeforeCommit();
        expireNow();
      }
      effectiveCap = Math.min(effectiveCap, rem!);
    }
    const queryTimeout = rem === undefined ? cap + CLIENT_EXPIRY_MARGIN_MS
      : isControl ? rem : effectiveCap + CLIENT_EXPIRY_MARGIN_MS;
    let res;
    try {
      // The verbatim schedule reproductions inject SQL-string-only clients, which cannot take a query config.
      res = await runRaw(config, queryTimeout);
    } catch (error) {
      // pg reports read expiry without cancelling the server statement or confirming its outcome.
      if (isQueryExpiry(error)) {
        expireNow(error);
      } else if (isConnectionLost(error)) {
        markDiscard(error);
      }
      throw error;
    }
    // Check deadline OUTSIDE try/catch so a late answer releases the client exactly once (F-T-052 F6c A).
    if (deadline !== undefined && performance.now() > deadline) {
      if (inCommitCheck) await rollbackBeforeCommit();
      expireNow();
    }
    return res;
  }
  const db: PoolClient = Object.assign(Object.create(client) as PoolClient, { query });
  if (hooks?.statementTimeoutMs !== undefined) statementCaps.set(db, hooks.statementTimeoutMs);
  async function commit(result?: T) {
    if (expiry) throw expiry;
    try {
      hooks?.beforeCommit?.(result);
    } catch (error) {
      await query("ROLLBACK");
      throw error;
    }
    if (deadline !== undefined) {
      // The final write of COMMIT itself cannot be limited by the server; run deferred work here first (F-T-052-578).
      if (remainingMs()! <= 0) {
        await rollbackBeforeCommit();
        expireNow();
      }
      inCommitCheck = true;
      try {
        await query("SET CONSTRAINTS ALL IMMEDIATE");
      } catch (error) {
        if (!expiry && !discard) await rollbackBeforeCommit();
        throw error;
      } finally {
        inCommitCheck = false;
      }
    }
    await query("COMMIT");
    hooks?.afterCommit?.(result);
  }
  try {
    await query("BEGIN");
    let result;
    try {
      if (hooks?.statementTimeoutMs !== undefined) await setStatementTimeout(db, hooks.statementTimeoutMs);
      result = await whileRunning(db, operation);
    } catch (error) {
      if (expiry) throw expiry;
      if (error instanceof HttpError && error.commit) await commit();
      else if (deadline !== undefined) {
        // Give ROLLBACK a bounded grace window so a server-side cancel (57014) rolls back cleanly
        // and preserves its original error instead of masking it with Query read timeout.
        try {
          await runRaw({ text: "ROLLBACK" }, CLIENT_EXPIRY_MARGIN_MS);
        } catch (rbError) {
          markDiscard(rbError);
        }
      } else await query("ROLLBACK");
      throw error;
    }
    await commit(result);
    return result;
  } finally {
    if (!expiry) {
      if (discard) client.release(discard);
      else client.release();
    }
  }
}

// Every name is checked before the database is touched: a skipped file would be a migration that is silently missing.
// Sorting puts two files with one number next to each other. Gaps are allowed (011 does not exist).
export async function migrationFiles(directory: URL): Promise<string[]> {
  const files = (await readdir(directory)).sort();
  files.forEach((file, index) => {
    if (!/^\d{3}_[a-z_]+\.sql$/.test(file)) throw new Error(`invalid migration file name: ${file}`);
    const previous = files[index - 1];
    if (previous?.slice(0, 3) === file.slice(0, 3)) throw new Error(`duplicate migration number: ${previous} and ${file}`);
  });
  return files;
}

// One transaction per file, so an upgrade never holds the locks of several files together. A failure keeps the files
// before it, and the next run continues from the failed one. The lock and the check inside each transaction let servers
// that start together apply every file once.
export async function migrate(pool: Pool, directory = new URL("../migrations/", import.meta.url)): Promise<void> {
  for (const file of await migrationFiles(directory)) {
    await transact(pool, async (db) => {
      await db.query("SELECT pg_advisory_xact_lock(786195022)");
      await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");
      if (await one(db, "SELECT 1 FROM schema_migrations WHERE filename = $1", [file])) return;
      await db.query(await readFile(new URL(file, directory), "utf8"));
      await db.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }, { statementTimeoutMs: 60_000 });
  }
}

export interface Account {
  id: string;
  handle: string;
  declared_adult: boolean;
  status: "active" | "suspended" | "banned" | "closed";
  interests: string[];
  languages: string[];
  profile_set: boolean;
  receive_calls: boolean;
  quiet_hours: import("@yaarian/shared").QuietHours | null;
}

export type PairKeyMode = "shared" | "exclusive";

// Transaction-scoped keys of docs/lock-coupling-design.md section 3: A(x) = (0, lock_seq) shared, then, for two
// accounts, P(x, y) = (lo, hi) in `pair` mode. Keys come first, in ascending order, and are released at COMMIT or
// ROLLBACK. PostgreSQL queues a new request behind a waiting exclusive one, so a block is never starved (F-T-029-121).
// An id with no account takes no key. Calling it again for a key already held is granted at once.
// `beforeEach` runs before every statement that can wait (the join check bounds each wait by its remaining budget, F-T-019-1201).
export async function lockPairKeys(db: PoolClient, ids: string[], pair: PairKeyMode, beforeEach?: () => Promise<void>): Promise<void> {
  const seqs = (await db.query<{ lock_seq: number }>(
    "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[...new Set(ids)]],
  )).rows.map((row) => row.lock_seq);
  for (const seq of seqs) {
    await beforeEach?.();
    await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [seq]);
  }
  if (seqs.length !== 2) return;
  await beforeEach?.();
  await db.query(pair === "shared" ? "SELECT pg_advisory_xact_lock_shared($1, $2)" : "SELECT pg_advisory_xact_lock($1, $2)", seqs);
}

// T-052 S5 only needs P exclusive: account closure can only make a pair eligible for erasure.
export async function lockErasePair(db: PoolClient, friendshipId: string): Promise<boolean> {
  const { rowCount } = await db.query(`SELECT pg_advisory_xact_lock(LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq))
    FROM friendships f JOIN accounts a ON a.id = f.account_a JOIN accounts b ON b.id = f.account_b WHERE f.id = $1`, [friendshipId]);
  return rowCount === 1;
}

// The call key C(x, y) = (lo, -hi) of section 3, level 4 of the lock order: shared by a consent OFF, exclusive for call
// creation (S2). The second int is negated, so C never meets A(x) = (0, seq) or P(x, y) = (lo, hi) (both second ints are
// positive) or the notice key R = (-lo, hi) (negative first int). Take it after lockPairKeys, in this one function (S0-6).
export async function lockCallKey(db: PoolClient, ids: string[], mode: PairKeyMode): Promise<void> {
  const seqs = (await db.query<{ lock_seq: number }>(
    "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[...new Set(ids)]],
  )).rows.map((row) => row.lock_seq);
  if (seqs.length !== 2) return;
  await db.query(mode === "shared" ? "SELECT pg_advisory_xact_lock_shared($1::int, -$2::int)" : "SELECT pg_advisory_xact_lock($1::int, -$2::int)", seqs);
}

// The notice key R(x, y) = (-lo, hi) of section 3 (S2b): exclusive only, taken by the pair notice job alone. Its FIRST int is
// negated, so it never meets A(x) = (0, seq), P(x, y) = (lo, hi) or C(x, y) = (lo, -hi). The job takes no other key: R, then the
// pair_notice row, then plain reads (S0-7). An id with no account takes no key.
export async function lockNoticeKey(db: PoolClient, ids: string[]): Promise<void> {
  const seqs = (await db.query<{ lock_seq: number }>(
    "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[...new Set(ids)]],
  )).rows.map((row) => row.lock_seq);
  if (seqs.length !== 2) return;
  await db.query("SELECT pg_advisory_xact_lock(-$1::int, $2::int)", seqs);
}

// The talk key T(x) = (lock_seq, 0) of each of two people (T-041 S6, design section 9): exclusive, in ascending order. Its
// second int is 0, which no other key has: A(x) = (0, lock_seq) and lock_seq begins at 1, P = (lo, hi), C = (lo, -hi),
// R = (-lo, hi). Its place in the one order: account keys, pair key, talk keys, friend_requests, talk_requests, call row,
// room_cleanup. So take it after lockPairKeys and before any row lock or write, and never beside the call key. An id with no
// account takes no key.
export async function lockTalkKeys(db: PoolClient, a: string, b: string): Promise<void> {
  const seqs = (await db.query<{ lock_seq: number }>(
    "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[a, b]],
  )).rows.map((row) => row.lock_seq);
  for (const seq of seqs) await db.query("SELECT pg_advisory_xact_lock($1::int, 0)", [seq]);
}

// The proof that a transaction holds the account key A(x) exclusive: only lockAccountForStatus makes one. keyHolds refuses
// an object made any other way, however it was cast, but for one made on purpose with the class of a real key
// (F-T-052-98), and lock-sites.ts refuses the ordinary casts. A rollback to a savepoint that was set BEFORE the lock lets
// the key go although the proof is still in the hand, so nobody takes the key inside a savepoint of their own.
class AccountKey {
  // Private members: no object written by hand, and no copy of a key, has this type.
  readonly #accountId: string;
  readonly #db: PoolClient;
  // The very mark of the transaction that took it: a client marked again does not revive it (F-T-052-226).
  readonly #mark: Mark | undefined;
  constructor(accountId: string, db: PoolClient) {
    this.#accountId = accountId;
    this.#db = db;
    this.#mark = markOf(db);
  }
  get running(): boolean { return this.#mark !== undefined && this.#mark === markOf(this.#db) && this.#mark.running; }
  get accountId(): string { return this.#accountId; }
  get db(): PoolClient { return this.#db; }
  static made(key: unknown): boolean { return typeof key === "object" && key !== null && #db in key; }
}
export type { AccountKey };

// A real key, in the transaction that took it, while that transaction runs.
export const keyHolds = (key: AccountKey, db: PoolClient): boolean =>
  AccountKey.made(key) && key.db === db && key.running;

// The account key A(x), exclusive, for a change of the account's status: every pair action of the account holds it shared,
// so each one has ended or has not begun. lock-sites.ts allows the exclusive mode nowhere else. Undefined: no such account.
export async function lockAccountForStatus(db: PoolClient, id: string): Promise<AccountKey | undefined> {
  const { rows } = await db.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [id]);
  return rows.length > 0 ? new AccountKey(id, db) : undefined;
}

// Membership transitions (block, request create, request respond): A shared and P exclusive, with no account row lock (S5d-2).
export async function lockMembership(db: PoolClient, a: string, b: string): Promise<void> {
  await lockPairKeys(db, [a, b], "exclusive");
}

// Runs plain reads in one REPEATABLE READ snapshot, so a precheck's reply is decided by a state that existed, never by
// reads from different instants (F-T-029-403). The connection is destroyed if the snapshot cannot be closed.
export async function snapshot<T>(pool: Pool, read: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let discard: Error | true | undefined;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await read(client);
  } catch (error) {
    if (isConnectionLost(error)) {
      discard ??= error instanceof Error ? error : true;
    }
    throw error;
  } finally {
    await client.query("ROLLBACK").catch((error: unknown) => {
      discard ??= error instanceof Error ? error : true;
    });
    client.release(discard);
  }
}

// Plain read of accounts (no row lock), for membership transitions and their prechecks. Account status is therefore
// read without a lock: a suspension slice must take A exclusive (OQ-6) so that it serializes with these (F-T-029-422).
export async function readAccounts(db: Db, ...ids: string[]): Promise<Map<string, Account>> {
  const result = await db.query<Account>("SELECT * FROM accounts WHERE id = ANY($1)", [ids]);
  return new Map(result.rows.map((row) => [row.id, row]));
}

export async function dbNow(db: Db): Promise<Date> {
  const row = await one<{ now: Date }>(db, "SELECT clock_timestamp() AS now");
  return row!.now;
}

// The rules below about who sees whom ask whether `other` is IN a set that does not depend on `other`: PostgreSQL reads
// such a set once for a statement, however many people discovery looks through (F-T-048-201). `viewer` and `other` are
// SQL expressions, and `viewer` is never a column of the person looked at.

// Whether the two are connected: friends, or a pending request between them whose time is not over. `requests` says
// which count: `seen` leaves a held one out, whose recipient does not know of it.
const connectedSql = (viewer: string, other: string, requests: "seen" | "all") => `(${other} IN (
    SELECT CASE WHEN f.account_a = ${viewer} THEN f.account_b ELSE f.account_a END FROM friendships f
    WHERE f.removed_at IS NULL AND (f.account_a = ${viewer} OR f.account_b = ${viewer}))
  OR ${other} IN (
    SELECT CASE WHEN p.sender = ${viewer} THEN p.recipient ELSE p.sender END FROM friend_requests p
    WHERE p.status = 'pending' AND p.expires_at > statement_timestamp() ${requests === "seen" ? "AND NOT p.held" : ""}
    AND (p.sender = ${viewer} OR p.recipient = ${viewer})))`;

// Line-blocked (T-048 S4, design 4.2): a block, in either direction, between a closed account of `viewer`'s line and
// `other`, while the two are not connected: friends, or a pending request that both see. So a block that comes after
// its target was closed still holds for the account that followed it. It counts only for the one who acts or would be
// shown something: the two arguments, SQL expressions, do not change places.
export const lineBlockedSql = (viewer: string, other: string) => `(${other} IN (
    SELECT CASE WHEN b.blocker = old.id THEN b.target ELSE b.blocker END
    FROM accounts mine
    JOIN accounts old ON old.line_id = mine.line_id AND old.status = 'closed'
    JOIN blocks b ON b.blocker = old.id OR b.target = old.id
    WHERE mine.id = ${viewer})
  AND NOT ${connectedSql(viewer, other, "seen")})`;

export async function lineBlocked(db: Db, viewer: string, other: string): Promise<boolean> {
  return Boolean(await one(db, `SELECT 1 WHERE ${lineBlockedSql("$1", "$2")}`, [viewer, other]));
}

// Shown (T-048 S6, design 5): `viewer` sees `other` while `other` has a sign-in that has not run out, because without
// one nobody can answer. Those who are connected see each other as before, a held request included: a sign-out must not
// look like a block to a friend, nor tell the sender of a held request from that of any other.
export const shownSql = (viewer: string, other: string) => `(EXISTS (
    SELECT 1 FROM sessions s WHERE s.account_id = ${other} AND s.expires_at > statement_timestamp())
  OR ${connectedSql(viewer, other, "all")})`;

export async function shown(db: Db, viewer: string, other: string): Promise<boolean> {
  return Boolean(await one(db, `SELECT 1 WHERE ${shownSql("$1", "$2")}`, [viewer, other]));
}

// Whether `viewer` sees the profile of the accounts row `them` (a table name or alias). The 404 of a profile, discovery
// and the `not_available` of a talk request all ask this, so that they cannot drift apart (T-041 S6).
export const visibleProfileSql = (viewer: string, them: string) => `(${them}.status = 'active' AND ${them}.declared_adult
  AND ${them}.profile_set
  AND NOT EXISTS (SELECT 1 FROM blocks WHERE (blocker = ${viewer} AND target = ${them}.id)
    OR (blocker = ${them}.id AND target = ${viewer}))
  AND NOT ${lineBlockedSql(viewer, `${them}.id`)} AND ${shownSql(viewer, `${them}.id`)})`;

export async function blocked(db: Db, a: string, b: string): Promise<boolean> {
  return Boolean(await one(db, `SELECT 1 FROM blocks WHERE (blocker = $1 AND target = $2)
    OR (blocker = $2 AND target = $1)`, [a, b]));
}
