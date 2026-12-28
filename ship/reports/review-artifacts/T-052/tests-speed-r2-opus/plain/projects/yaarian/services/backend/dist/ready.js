// GET /readyz (T-051 H2): can this instance serve now? Postgres and Redis must both answer, after the migrations.
import { Pool } from "pg";
import { READY_POOL_SIZE } from "./config.js";
// Far above a healthy answer on one machine (milliseconds), and below the 1.5 s and 2.5 s that people's own requests
// wait for Redis and for a connection, so a probe learns of the trouble before they do.
export const READY_LIMIT_MS = 1_000;
export const READY_RESULT_MS = 1_000;
// One connection of its own, so that a slow database never costs the pools that serve people one.
export function createReadyPool(connectionString) {
    const pool = new Pool({
        connectionString, max: READY_POOL_SIZE, application_name: "yaarian_ready", connectionTimeoutMillis: READY_LIMIT_MS,
        statement_timeout: READY_LIMIT_MS, query_timeout: READY_LIMIT_MS,
    });
    pool.on("error", () => undefined); // the next look reports it
    return pool;
}
// One question. A database that refuses writes, as a standby does, cannot serve and does not count.
export async function writable(pool) {
    const { rows } = await pool.query("SHOW transaction_read_only");
    if (rows[0]?.transaction_read_only !== "off")
        throw new Error("read_only");
}
export function createReadiness(checks, changed, now = () => performance.now()) {
    let last = { ready: true, at: -Infinity };
    let asking;
    // Stays set while a check is unanswered, also past the limit: no second question meanwhile.
    let pending;
    function ask() {
        const since = now();
        const answer = Promise.allSettled([checks.postgres(), checks.redis()])
            .then((results) => results.every((result) => result.status === "fulfilled"))
            .finally(() => { pending = undefined; });
        return { answer, since };
    }
    // An answer counts only within the limit from the start of its own check (F-T-051-331). The elapsed clock says so,
    // because a busy process runs the timer late, and the answer can then come first.
    async function look() {
        if (!checks.migrated())
            return false;
        const { answer, since } = pending ??= ask();
        const left = () => READY_LIMIT_MS - (now() - since);
        if (left() <= 0)
            return false;
        let timer;
        const late = new Promise((resolve) => { timer = setTimeout(resolve, left(), false); });
        const good = await Promise.race([answer, late]).finally(() => clearTimeout(timer));
        return good && left() > 0;
    }
    return async () => {
        if (now() - last.at < READY_RESULT_MS)
            return last.ready;
        asking ??= look().then((ready) => {
            if (ready !== last.ready)
                changed(ready);
            last = { ready, at: now() };
            return ready;
        }).finally(() => { asking = undefined; });
        return asking;
    };
}
