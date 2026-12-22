import { readdir, readFile } from "node:fs/promises";
import { Client, type Pool, type PoolClient, type QueryConfig, type QueryResultRow } from "pg";

import { HttpError } from "./http.js";

export type Db = Pool | PoolClient;
export interface AppPools {
  foreground: Pool;
  maintenance: Pool;
  delivery: Pool;
  preAuth: Pool;
}

// Must exceed the longest legitimate row-lock hold in the backend: T-016 cleanRoom holds a call row across up to five
// 2 s LiveKit calls, and every lockCall waiter queues behind it (D-141, F-T-019-1541). The join path sets its own caps.
export const DEFAULT_STATEMENT_TIMEOUT_MS = 12_000;
export const CLIENT_EXPIRY_MARGIN_MS = 500;
export const POOL_CHECKOUT_TIMEOUT_MS = 2_500;
const QUERY_EXPIRY_MESSAGE = "Query read timeout";

export async function one<T extends QueryResultRow>(db: Db, sql: string, args: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, args)).rows[0];
}

export interface CommitHooks<T> {
  beforeCommit?(result: T | undefined): void;
  afterCommit?(result: T | undefined): void;
  statementTimeoutMs?: number;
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

export async function transact<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>,
  hooks?: CommitHooks<T>): Promise<T> {
  const client = await pool.connect();
  const isPgClient: boolean = client instanceof Client;
  let expiry: Error | undefined;
  async function query(request: string | QueryConfig, values?: unknown[]) {
    if (expiry) throw expiry;
    const cap = statementCaps.get(db) ?? DEFAULT_STATEMENT_TIMEOUT_MS;
    const config = typeof request === "string" ? { text: request, ...(values && { values }) } : request;
    const bounded = { ...config, query_timeout: cap + CLIENT_EXPIRY_MARGIN_MS };
    try {
      // The verbatim schedule reproductions inject SQL-string-only clients, which cannot take a query config.
      return await (isPgClient ? client.query(bounded)
        : expireAfter(client.query(config.text, config.values), bounded.query_timeout));
    } catch (error) {
      // pg reports read expiry without cancelling the server statement or confirming its outcome.
      if (isQueryExpiry(error)) {
        expiry = error;
        client.release(error);
      }
      throw error;
    }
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
    await query("COMMIT");
    hooks?.afterCommit?.(result);
  }
  try {
    await query("BEGIN");
    let result;
    try {
      if (hooks?.statementTimeoutMs !== undefined) await setStatementTimeout(db, hooks.statementTimeoutMs);
      result = await operation(db);
    } catch (error) {
      if (expiry) throw expiry;
      if (error instanceof HttpError && error.commit) await commit();
      else await query("ROLLBACK");
      throw error;
    }
    await commit(result);
    return result;
  } finally {
    if (!expiry) client.release();
  }
}

export async function migrate(pool: Pool): Promise<void> {
  const directory = new URL("../migrations/", import.meta.url);
  const files = (await readdir(directory)).filter((name) => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort();
  await transact(pool, async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(786195022)");
    await db.query("CREATE TABLE IF NOT EXISTS schema_migrations (filename text PRIMARY KEY)");
    for (const file of files) {
      if (await one(db, "SELECT 1 FROM schema_migrations WHERE filename = $1", [file])) continue;
      await db.query(await readFile(new URL(file, directory), "utf8"));
      await db.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
    }
  }, { statementTimeoutMs: 60_000 });
}

export interface Account {
  id: string;
  handle: string;
  declared_adult: boolean;
  status: "active" | "suspended" | "banned";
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

// The pair helper: A shared and P shared first (a block, unfriend or request transition excludes every pair path of
// its pair), then the transitional account FOR UPDATE that legacy paths keep until their slice.
export async function lockAccounts(db: PoolClient, ...ids: string[]): Promise<Map<string, Account>> {
  await lockPairKeys(db, ids, "shared");
  const result = await db.query<Account>(
    'SELECT * FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE "C" FOR UPDATE', [ids],
  );
  return new Map(result.rows.map((row) => [row.id, row]));
}

// Membership transitions (block, request create, request respond): A shared and P exclusive, then KEY SHARE on the two
// account rows in ID order, the order every legacy path locks them in. The foreign-key checks of the later INSERTs
// take that same lock in the blocker's or sender's order, which crosses a legacy chat in a three-account cycle when
// that account has the higher ID (F-T-029-401, 402). KEY SHARE is not FOR UPDATE: S5 removes it with the account locks.
export async function lockMembership(db: PoolClient, a: string, b: string): Promise<void> {
  await lockPairKeys(db, [a, b], "exclusive");
  await shareAccountRows(db, [a, b]);
}

// The transitional level-6 account lock of the keyed classes: FOR KEY SHARE in ID order (the order of every legacy account FOR
// UPDATE), so a later foreign-key check on these rows is already held by this transaction and never a new wait edge (F-T-029-1641).
// It conflicts only with a legacy account FOR UPDATE. S5 removes it together with those locks.
export async function shareAccountRows(db: PoolClient, ids: readonly string[]): Promise<void> {
  await db.query('SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE "C" FOR KEY SHARE', [ids]);
}

// Runs plain reads in one REPEATABLE READ snapshot, so a precheck's reply is decided by a state that existed, never by
// reads from different instants (F-T-029-403). The connection is destroyed if the snapshot cannot be closed.
export async function snapshot<T>(pool: Pool, read: (db: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let healthy = true;
  try {
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    return await read(client);
  } finally {
    await client.query("ROLLBACK").catch(() => { healthy = false; });
    client.release(healthy ? undefined : true);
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

export async function blocked(db: Db, a: string, b: string): Promise<boolean> {
  return Boolean(await one(db, `SELECT 1 FROM blocks WHERE (blocker = $1 AND target = $2)
    OR (blocker = $2 AND target = $1)`, [a, b]));
}
