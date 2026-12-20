import type { Pool, PoolClient } from "pg";

import { one, type Db } from "../db.js";
import {
  AUTH_CLIENT_MARGIN_MS, AUTH_LOCK_CAP_MS, AUTH_STATEMENT_CAP_MS, budgetExpired, remainingMs, type Deadline,
} from "./deadline.js";

export interface Session {
  accountId: string;
  expiresAt: Date;
  tokenHash: string;
  checkedAt: Date;
}

const SESSION_SQL = `
  SELECT account_id AS "accountId", expires_at AS "expiresAt", token_hash AS "tokenHash", clock_timestamp() AS "checkedAt"
  FROM sessions JOIN accounts ON accounts.id = sessions.account_id
  WHERE token_hash = $1 AND expires_at > clock_timestamp() AND accounts.status = 'active'
`;

// Bound a wait without cancelling it: the loser's outcome is always consumed, so it never becomes unhandled.
function within<T>(pending: Promise<T>, ms: number, onLate?: (value: T) => void): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let late = false;
    const timer = setTimeout(() => { late = true; reject(budgetExpired()); }, ms);
    pending.then((value) => {
      clearTimeout(timer);
      if (late) onLate?.(value); else resolve(value);
    }, (error: unknown) => {
      clearTimeout(timer);
      if (!late) reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
}

function capsFor(deadline: Deadline): { statementMs: number; lockMs: number } {
  const remaining = Math.floor(remainingMs(deadline));
  if (remaining < 1) throw budgetExpired();
  return { statementMs: Math.min(AUTH_STATEMENT_CAP_MS, remaining), lockMs: Math.min(AUTH_LOCK_CAP_MS, remaining) };
}

// A database-side cap firing is the same outcome as the budget: 503 internal.
const SERVER_CAP_CODES = new Set(["57014", "55P03"]);
const isServerCap = (error: unknown) => typeof error === "object" && error !== null && "code" in error &&
  SERVER_CAP_CODES.has(String((error as { code: unknown }).code));

/** Pool path: a bounded connection wait, then a read-only transaction whose caps are the remaining budget. */
async function lookupOnPool(pool: Pool, tokenHash: string, deadline: Deadline | undefined): Promise<Session | undefined> {
  const waitMs = deadline ? Math.floor(remainingMs(deadline)) : undefined;
  if (waitMs !== undefined && waitMs < 1) throw budgetExpired();
  const pending = pool.connect();
  // A grant that arrives after the budget is released at once, never held or leaked.
  const client: PoolClient = waitMs === undefined ? await pending : await within(pending, waitMs, (late) => late.release());
  let caps: ReturnType<typeof capsFor>;
  try {
    caps = capsFor(deadline ?? { expiresAt: performance.now() + AUTH_STATEMENT_CAP_MS });
  } catch (error) {
    client.release();
    throw error;
  }
  const { statementMs, lockMs } = caps;
  let failure: Error | true | undefined;
  try {
    await client.query(`BEGIN READ ONLY; SET LOCAL statement_timeout = ${statementMs}; SET LOCAL lock_timeout = ${lockMs}`);
    const row = await within(one<Session>(client, SESSION_SQL, [tokenHash]), statementMs + AUTH_CLIENT_MARGIN_MS);
    await client.query("ROLLBACK");
    if (deadline && remainingMs(deadline) <= 0) throw budgetExpired();
    return row;
  } catch (error) {
    // Cancel by discarding: a connection with an unknown statement outcome never goes back to the pool.
    failure = error instanceof Error ? error : true;
    throw isServerCap(error) ? budgetExpired() : error;
  } finally {
    client.release(failure);
  }
}

/**
 * The session row for a token hash. On a `Pool` the lookup runs under the section-11 caps (own connection, statement
 * cap min(1.5 s, remaining budget), lock cap 1 s). On a `PoolClient` the caller's transaction owns its caps, so only
 * the budget is checked before the query.
 */
export async function lookupSession(db: Db, tokenHash: string, deadline?: Deadline): Promise<Session | undefined> {
  if (!("release" in db)) return lookupOnPool(db, tokenHash, deadline);
  if (deadline && remainingMs(deadline) < 1) throw budgetExpired();
  return one<Session>(db, SESSION_SQL, [tokenHash]);
}
