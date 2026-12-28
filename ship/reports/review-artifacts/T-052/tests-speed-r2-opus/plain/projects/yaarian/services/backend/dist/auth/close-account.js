import { endLiveCall } from "../calls/end.js";
import { hasLockBudget } from "../budget.js";
import { dbNow, keyHolds, one } from "../db.js";
import { endRequestsOf } from "../friends.js";
import { HttpError } from "../http.js";
import { endTalkRequestsOf } from "../talk/end.js";
// The longest wait for a call row that another holds.
export const CALL_WAIT_MS = 5_000;
// Lock not available, query canceled: lock_timeout and statement_timeout.
const WAIT_OVER = new Set(["55P03", "57014"]);
/**
 * Closes the account, ends its sign-ins, open friend and talk requests and live call, and returns its line.
 *
 * `undefined`: no row matched `onlyIf`, so this call closed nothing and ended no request or call. The caller must decide
 * what that means (another closed it first, or it changed meanwhile). The sign-ins are deleted all the same: they go
 * before the account row in the lock order. A caller that must keep them rolls back.
 */
export async function closeAccount(tx, key, { onlyIf, between, heldCall, onEnded }) {
    const { accountId } = await signOut(tx.db, key, heldCall);
    const closed = await closeRow(tx.db, key, onlyIf);
    if (!closed)
        return undefined;
    if (between !== "nothing")
        await uncommitted(() => between(closed.lineId));
    const ended = await endOpen(tx, accountId, heldCall);
    if (onEnded)
        await onEnded(ended);
    return closed;
}
/** For a suspended or banned account: its sign-ins, open requests and live call end, and the row stays as it is. */
export async function endForBarred(tx, key, { between, heldCall }) {
    const { accountId } = await signOut(tx.db, key, heldCall);
    await uncommitted(between);
    await endOpen(tx, accountId, heldCall);
}
// An error marked to commit would store a closing that has done only half: it goes up unmarked (F-T-052-211). The
// function is called in here, so that a throw before its promise does too (F-T-051-346).
async function uncommitted(between) {
    try {
        await between();
    }
    catch (error) {
        if (error instanceof HttpError && error.commit)
            throw new HttpError(error.status, error.code, false, error.logCode);
        throw error;
    }
}
// What the compiler cannot say: a real key, this transaction's, and the transaction not yet ended.
function checkKey(db, key) {
    if (!keyHolds(key, db))
        throw new Error("an account key closes only in the transaction that took it");
}
async function signOut(db, key, heldCall) {
    checkKey(db, key);
    if (heldCall === "wait" && hasLockBudget(db))
        throw new Error("a closing that waits for a call runs without a lock budget");
    if (heldCall === "within-budget" && !hasLockBudget(db))
        throw new Error("a closing within a budget needs a lock budget");
    await db.query("DELETE FROM sessions WHERE account_id = $1", [key.accountId]);
    return key;
}
async function endOpen(tx, accountId, heldCall) {
    const { db, deliver, services: { delivery } } = tx;
    const friend = await endRequestsOf(db, deliver, delivery, accountId);
    const talk = await endTalkRequestsOf(db, deliver, delivery, accountId);
    await endCallOf(tx, accountId, heldCall); // the last step that can wait (design of S6)
    return { friend, talk };
}
/**
 * The row alone, closed. Only for an account whose sign-ins, requests and call have ended before (a deletion of a suspended
 * account); everything else closes through closeAccount.
 */
export async function closeRow(db, key, onlyIf) {
    checkKey(db, key);
    // A closed account has a line and no detail of a suspension (029, 035). A first account has no line yet.
    const closed = await one(db, `
    UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(), install_hash = NULL,
      line_id = COALESCE(line_id, gen_random_uuid()), suspended_until = NULL, status_reason = NULL
    WHERE id = $1 AND CASE $2::text WHEN 'not-closed' THEN status <> 'closed'
      WHEN 'suspension-over' THEN status = 'suspended' AND suspended_until <= clock_timestamp()
      ELSE status = 'active' AND profile_set::text = $2 END RETURNING line_id
  `, [key.accountId, typeof onlyIf === "string" ? onlyIf : String(onlyIf.activeWithProfileSet)]);
    return closed && { lineId: closed.line_id };
}
// The closed account's one live call ends as by its own hang-up, cancel or decline (D-364 (a)). No pair key: its account
// key is held exclusive, and a pair's act on the call holds it shared. With "skip", a writer that holds the row without a
// key is not waited for: after a room repair the must-end loop ends the call, and the ring sweep ends it itself, as
// expired.
async function endCallOf({ db, deliver, services }, accountId, heldCall) {
    if (heldCall === "leave")
        return;
    const select = `SELECT * FROM calls WHERE state IN ('ringing', 'accepted') AND (caller = $1 OR callee = $1) FOR UPDATE`;
    const call = heldCall === "skip" ? await one(db, `${select} SKIP LOCKED`, [accountId])
        : heldCall === "wait" ? await withinCallWait(db, () => one(db, select, [accountId]))
            : await one(db, select, [accountId]);
    // The time after the row is locked: a ring that ran out meanwhile is `expired`, not cancelled or declined.
    if (call)
        await endLiveCall(db, deliver, services, call, await dbNow(db), { cause: "hangup", by: accountId, closeRoom: "later" });
}
// Both limits are lowered to CALL_WAIT_MS for `statement`, never raised, and put back after it. statement_timeout too:
// lock_timeout starts again for every holder that is waited for (F-T-030-1141). pg_settings gives milliseconds, 0 for none.
const limit = (name) => `set_config('${name}', LEAST(NULLIF((SELECT setting::int FROM pg_settings WHERE name = '${name}'), 0), $1::int)::text, true)`;
async function withinCallWait(db, statement) {
    const before = (await one(db, "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement"));
    await db.query(`SELECT ${limit("lock_timeout")}, ${limit("statement_timeout")}`, [CALL_WAIT_MS]);
    let result;
    try {
        result = await statement();
    }
    catch (error) {
        if (WAIT_OVER.has(String(error?.code)))
            throw new HttpError(503, "internal");
        throw error;
    }
    await db.query("SELECT set_config('lock_timeout', $1, true), set_config('statement_timeout', $2, true)", [before.lock, before.statement]);
    return result;
}
