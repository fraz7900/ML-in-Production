import type { Pool } from "pg";

import { one, type Db } from "../db.js";
import {
  AUTH_CLIENT_MARGIN_MS, AUTH_LOCK_CAP_MS, AUTH_STATEMENT_CAP_MS, budgetExpired, remainingMs, type Deadline,
} from "./deadline.js";

export interface Session {
  accountId: string;
  expiresAt: Date;
  tokenHash: string;
  checkedAt: Date;
  status: "active" | "suspended" | "banned" | "closed";
}

// The status is read, not filtered: what a suspended person is told differs from what a dead sign-in is told (T-053).
const SESSION_SQL = `
  SELECT account_id AS "accountId", expires_at AS "expiresAt", token_hash AS "tokenHash", clock_timestamp() AS "checkedAt",
    accounts.status
  FROM sessions JOIN accounts ON accounts.id = sessions.account_id
  WHERE token_hash = $1 AND expires_at > clock_timestamp()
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

// Reserve time for a SET LOCAL reply before dispatching SELECT with its server caps.
const capsFor = (remaining: number) =>
  Math.min(AUTH_STATEMENT_CAP_MS, remaining - Math.min(25, Math.floor(remaining / 2)));
const setCaps = (ms: number) => `SET LOCAL statement_timeout = ${ms}; SET LOCAL lock_timeout = ${Math.min(AUTH_LOCK_CAP_MS, ms)}`;

// A clean SELECT/ROLLBACK can finish up to 5 ms late. Only the connection can be reused after the deadline.
const CLEANUP_GRACE_MS = 5;
function roundTrip<T>(query: () => Promise<T>, deadline?: Deadline, grace = 0, cap = AUTH_STATEMENT_CAP_MS): Promise<T> {
  const ms = Math.min(cap + AUTH_CLIENT_MARGIN_MS, deadline ? Math.floor(remainingMs(deadline) + grace) : Infinity);
  if (ms < 1) throw budgetExpired();
  return within(query(), ms);
}

// A database-side cap firing is the same outcome as the budget: 503 internal.
const SERVER_CAP_CODES = new Set(["57014", "55P03"]);
const isServerCap = (error: unknown) => typeof error === "object" && error !== null && "code" in error &&
  SERVER_CAP_CODES.has(String((error as { code: unknown }).code));

async function lookupOnPool(pool: Pool, tokenHash: string, deadline?: Deadline, signal?: AbortSignal): Promise<Session | undefined> {
  const remaining = () => deadline ? Math.floor(remainingMs(deadline)) : Infinity;
  const waitMs = remaining();
  if (waitMs < 1) throw budgetExpired();
  const pending = pool.connect();
  const client = deadline ? await within(pending, waitMs, (late) => late.release()) : await pending;
  const afterConnect = remaining();
  // A phone that left while this waited gets nothing read: many such would use up the connections (T-056, D-610).
  if (afterConnect < 1 || signal?.aborted) {
    client.release();
    throw budgetExpired();
  }
  let statementMs = capsFor(afterConnect);
  let failure: Error | true | undefined;
  let row: Session | undefined;
  let selected: boolean;
  try {
    await roundTrip(() => client.query(`BEGIN READ ONLY; ${setCaps(statementMs)}`), deadline);
    const left = remaining();
    if (left >= 1 && statementMs > left) {
      statementMs = capsFor(left);
      await roundTrip(() => client.query(setCaps(statementMs)), deadline);
    }
    selected = statementMs <= remaining();
    if (selected) {
      row = await roundTrip(() => one<Session>(client, SESSION_SQL, [tokenHash]), deadline, CLEANUP_GRACE_MS, statementMs);
    }
    await roundTrip(() => client.query("ROLLBACK"), deadline, CLEANUP_GRACE_MS);
  } catch (error) {
    failure = error instanceof Error ? error : true;
    throw isServerCap(error) ? budgetExpired() : error;
  } finally {
    client.release(failure);
  }
  if (!selected) throw budgetExpired();
  return row;
}

/**
 * The session row for a token hash. On a `Pool` the lookup runs under the section-11 caps (own connection, statement
 * cap at most 1.5 s and a lock cap at most 1 s). On a `PoolClient` the transaction owner manages caps and cleanup.
 * On a `Pool`, a `signal` that is aborted by the time the connection arrives ends the lookup before it begins.
 */
export async function lookupSession(db: Db, tokenHash: string, deadline?: Deadline,
  signal?: AbortSignal): Promise<Session | undefined> {
  if ("release" in db && deadline && remainingMs(deadline) < 1) throw budgetExpired();
  const row = "release" in db ? await one<Session>(db, SESSION_SQL, [tokenHash])
    : await lookupOnPool(db, tokenHash, deadline, signal);
  if (deadline && remainingMs(deadline) <= 0) throw budgetExpired();
  return row;
}
