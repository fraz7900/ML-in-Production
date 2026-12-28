import { one } from "../db.js";
import { AUTH_CLIENT_MARGIN_MS, AUTH_LOCK_CAP_MS, AUTH_STATEMENT_CAP_MS, budgetExpired, remainingMs, } from "./deadline.js";
// The status is read, not filtered: what a suspended person is told differs from what a dead sign-in is told (T-053).
const SESSION_SQL = `
  SELECT account_id AS "accountId", expires_at AS "expiresAt", token_hash AS "tokenHash", clock_timestamp() AS "checkedAt",
    accounts.status
  FROM sessions JOIN accounts ON accounts.id = sessions.account_id
  WHERE token_hash = $1 AND expires_at > clock_timestamp()
`;
// Bound a wait without cancelling it: the loser's outcome is always consumed, so it never becomes unhandled.
function within(pending, ms, onLate) {
    return new Promise((resolve, reject) => {
        let late = false;
        const timer = setTimeout(() => { late = true; reject(budgetExpired()); }, ms);
        pending.then((value) => {
            clearTimeout(timer);
            if (late)
                onLate?.(value);
            else
                resolve(value);
        }, (error) => {
            clearTimeout(timer);
            if (!late)
                reject(error instanceof Error ? error : new Error(String(error)));
        });
    });
}
// Reserve time for a SET LOCAL reply before dispatching SELECT with its server caps.
const capsFor = (remaining) => Math.min(AUTH_STATEMENT_CAP_MS, remaining - Math.min(25, Math.floor(remaining / 2)));
const setCaps = (ms) => `SET LOCAL statement_timeout = ${ms}; SET LOCAL lock_timeout = ${Math.min(AUTH_LOCK_CAP_MS, ms)}`;
// A clean SELECT/ROLLBACK can finish up to 5 ms late. Only the connection can be reused after the deadline.
const CLEANUP_GRACE_MS = 5;
function roundTrip(query, deadline, grace = 0, cap = AUTH_STATEMENT_CAP_MS) {
    const ms = Math.min(cap + AUTH_CLIENT_MARGIN_MS, deadline ? Math.floor(remainingMs(deadline) + grace) : Infinity);
    if (ms < 1)
        throw budgetExpired();
    return within(query(), ms);
}
// A database-side cap firing is the same outcome as the budget: 503 internal.
const SERVER_CAP_CODES = new Set(["57014", "55P03"]);
const isServerCap = (error) => typeof error === "object" && error !== null && "code" in error &&
    SERVER_CAP_CODES.has(String(error.code));
async function lookupOnPool(pool, tokenHash, deadline) {
    const remaining = () => deadline ? Math.floor(remainingMs(deadline)) : Infinity;
    const waitMs = remaining();
    if (waitMs < 1)
        throw budgetExpired();
    const pending = pool.connect();
    const client = deadline ? await within(pending, waitMs, (late) => late.release()) : await pending;
    const afterConnect = remaining();
    if (afterConnect < 1) {
        client.release();
        throw budgetExpired();
    }
    let statementMs = capsFor(afterConnect);
    let failure;
    let row;
    let selected;
    try {
        await roundTrip(() => client.query(`BEGIN READ ONLY; ${setCaps(statementMs)}`), deadline);
        const left = remaining();
        if (left >= 1 && statementMs > left) {
            statementMs = capsFor(left);
            await roundTrip(() => client.query(setCaps(statementMs)), deadline);
        }
        selected = statementMs <= remaining();
        if (selected) {
            row = await roundTrip(() => one(client, SESSION_SQL, [tokenHash]), deadline, CLEANUP_GRACE_MS, statementMs);
        }
        await roundTrip(() => client.query("ROLLBACK"), deadline, CLEANUP_GRACE_MS);
    }
    catch (error) {
        failure = error instanceof Error ? error : true;
        throw isServerCap(error) ? budgetExpired() : error;
    }
    finally {
        client.release(failure);
    }
    if (!selected)
        throw budgetExpired();
    return row;
}
/**
 * The session row for a token hash. On a `Pool` the lookup runs under the section-11 caps (own connection, statement
 * cap at most 1.5 s and a lock cap at most 1 s). On a `PoolClient` the transaction owner manages caps and cleanup.
 */
export async function lookupSession(db, tokenHash, deadline) {
    if ("release" in db && deadline && remainingMs(deadline) < 1)
        throw budgetExpired();
    const row = "release" in db ? await one(db, SESSION_SQL, [tokenHash]) : await lookupOnPool(db, tokenHash, deadline);
    if (deadline && remainingMs(deadline) <= 0)
        throw budgetExpired();
    return row;
}
