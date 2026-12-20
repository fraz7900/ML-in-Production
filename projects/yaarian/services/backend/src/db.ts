import { readdir, readFile } from "node:fs/promises";
import type { Pool, PoolClient, QueryResultRow } from "pg";

import { HttpError } from "./http.js";

export type Db = Pool | PoolClient;

export async function one<T extends QueryResultRow>(db: Db, sql: string, args: unknown[] = []): Promise<T | undefined> {
  return (await db.query<T>(sql, args)).rows[0];
}

export async function transact<T>(pool: Pool, operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    let result;
    try {
      result = await operation(client);
    } catch (error) {
      await client.query(error instanceof HttpError && error.commit ? "COMMIT" : "ROLLBACK");
      throw error;
    }
    await client.query("COMMIT");
    return result;
  } finally {
    client.release();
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
  });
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
export async function lockPairKeys(db: PoolClient, ids: string[], pair: PairKeyMode): Promise<void> {
  const seqs = (await db.query<{ lock_seq: number }>(
    "SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[...new Set(ids)]],
  )).rows.map((row) => row.lock_seq);
  for (const seq of seqs) await db.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [seq]);
  if (seqs.length !== 2) return;
  await db.query(pair === "shared" ? "SELECT pg_advisory_xact_lock_shared($1, $2)" : "SELECT pg_advisory_xact_lock($1, $2)", seqs);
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
  await db.query('SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE "C" FOR KEY SHARE', [[a, b]]);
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
