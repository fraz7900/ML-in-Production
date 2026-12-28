import { isConnectionLost, whileRunning } from "./db.js";
import { HttpError } from "./http.js";
// D-141: no statement runs longer than 12 s, whatever the budget.
export const STATEMENT_CAP_MS = 12_000;
export const DEFAULT_LOCK_BUDGET_MS = 10_000;
// The authorization of one socket delivery; the same 3 s the per-wait lock_timeout had.
export const SOCKET_AUTHORIZE_BUDGET_MS = 3_000;
const CLIENT_SLACK_MS = 500;
const SQLSTATE_LOCK_NOT_AVAILABLE = "55P03";
const SQLSTATE_QUERY_CANCELED = "57014";
const budgetExpired = () => new HttpError(503, "internal");
// Rejects with the class's 503 when `work` has not settled within `ms`, and runs `onExpiry` so the caller can mark the
// connection as unusable.
async function within(work, ms, onExpiry) {
    let timer;
    const clock = new Promise((_, reject) => {
        timer = setTimeout(() => { onExpiry(); reject(budgetExpired()); }, ms);
    });
    work.catch(() => undefined);
    try {
        return await Promise.race([work, clock]);
    }
    finally {
        clearTimeout(timer);
    }
}
// The SQLSTATE of an error the server answered with. Driver, socket and timer errors have none.
const sqlState = (error) => typeof error === "object" && error !== null && "code" in error && typeof error.code === "string" &&
    /^[0-9A-Z]{5}$/.test(error.code) ? error.code : undefined;
function isTimeout(error) {
    const code = sqlState(error);
    return code === SQLSTATE_LOCK_NOT_AVAILABLE || code === SQLSTATE_QUERY_CANCELED;
}
// The clients made below: whoever must not run under a lock budget asks, instead of comparing times (F-T-052-64).
// A property, so that a wrapper round a budgeted client has it too (F-T-052-84).
const BUDGETED = Symbol("lock budget");
export const hasLockBudget = (client) => Reflect.get(client, BUDGETED) === true;
// `client` with a query() that spends the budget. Everything else (release, escapeIdentifier, ...) is the client's own.
function budgetedClient(client, deadline, destroy, caps) {
    const query = async (text, values) => {
        const remaining = Math.min(deadline - Date.now(), STATEMENT_CAP_MS);
        if (remaining <= 0)
            throw budgetExpired();
        const run = async () => {
            await client.query("SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)", [`${Math.min(remaining, caps.lockCapMs ?? remaining)}ms`, `${Math.min(remaining, caps.statementCapMs ?? remaining)}ms`]);
            // A slow acknowledgement above must not buy time: the budget may have run out while it was in flight (F-T-029-501).
            if (deadline - Date.now() <= 0)
                throw budgetExpired();
            return client.query(text, values);
        };
        try {
            return await within(run(), remaining + CLIENT_SLACK_MS, destroy);
        }
        catch (error) {
            if (isConnectionLost(error))
                destroy(error);
            throw isTimeout(error) ? budgetExpired() : error;
        }
    };
    return Object.create(client, { query: { value: query }, [BUDGETED]: { value: true } });
}
export async function transactWithin(pool, budgetMs, operation, caps = {}) {
    const deadline = Date.now() + budgetMs;
    if (budgetMs <= 0)
        throw budgetExpired();
    let checkoutExpired = false;
    const client = await within(pool.connect().then((granted) => {
        if (!checkoutExpired)
            return granted;
        granted.release();
        throw budgetExpired();
    }), budgetMs, () => { checkoutExpired = true; });
    if (Date.now() >= deadline) {
        client.release();
        throw budgetExpired();
    }
    let discard;
    const destroy = (error) => { discard ??= error instanceof Error ? error : true; };
    const control = (sql) => within(client.query(sql), Math.max(deadline - Date.now(), 0) + CLIENT_SLACK_MS, destroy);
    // COMMIT: a lock or statement timeout inside it is the class's 503 (F-T-029-502). A failure the server did not answer
    // with a SQLSTATE (driver timeout, lost connection), a timeout (D-157), or a fatal PostgreSQL connection state
    // (57P01-03, class 08; T-048 S7) destroys the connection so a dying socket is never handed to a waiting request.
    // The failure is thrown, so a transaction that did not commit never emits its events.
    const commit = async () => {
        try {
            await control("COMMIT");
        }
        catch (error) {
            if (sqlState(error) === undefined || isTimeout(error) || isConnectionLost(error))
                destroy(error);
            throw isTimeout(error) ? budgetExpired() : error;
        }
    };
    try {
        try {
            await control("BEGIN");
        }
        catch (error) {
            if (isConnectionLost(error))
                destroy(error);
            throw error;
        }
        let result;
        try {
            result = await whileRunning(budgetedClient(client, deadline, destroy, caps), operation);
        }
        catch (error) {
            // An error marked to commit still commits (its events are emitted), unless the budget has expired: then only the
            // ROLLBACK is issued and the caller gets the 503, not an error whose events would describe a rolled-back change.
            const commits = error instanceof HttpError && error.commit && deadline - Date.now() > 0;
            if (commits)
                await commit();
            else
                await control("ROLLBACK").catch(destroy);
            throw error instanceof HttpError && error.commit && !commits ? budgetExpired() : error;
        }
        // No COMMIT after the budget has expired (F-T-029-501).
        if (deadline - Date.now() <= 0) {
            await control("ROLLBACK").catch(destroy);
            throw budgetExpired();
        }
        await commit();
        return result;
    }
    finally {
        client.release(discard);
    }
}
