import { readdir, readFile } from "node:fs/promises";
import { Client, type Pool, type PoolClient, type QueryConfig, type QueryResultRow } from "pg";

import { HttpError } from "./http.js";

export type Db = Pool | PoolClient;
// Must exceed the longest legitimate row-lock hold in the backend: T-016 cleanRoom holds a call row across up to five
// 2 s LiveKit calls, and every lockCall waiter queues behind it (D-141, F-T-019-1541). The join path sets its own caps.
export const DEFAULT_STATEMENT_TIMEOUT_MS = 12_000;
export const CLIENT_EXPIRY_MARGIN_MS = 500;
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

export async function lockAccounts(db: PoolClient, ...ids: string[]): Promise<Map<string, Account>> {
  const result = await db.query<Account>(
    'SELECT * FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE "C" FOR UPDATE', [ids],
  );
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
