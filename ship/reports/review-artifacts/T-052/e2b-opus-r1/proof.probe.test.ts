// Fresh Opus, round 1 of T-052 E2b at a405dccc: a later builder's mistakes with the key, the end of a suspension, the budget.
// Writes what happens to proof-results.txt; asserts only that each situation was really reached.
import { appendFileSync, writeFileSync } from "node:fs";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { closeAccount, type Closing } from "@src/auth/close-account.js";
import { hasLockBudget, transactWithin } from "@src/budget.js";
import { lockAccountForStatus, transact, type AccountKey } from "@src/db.js";
import { change, changeWithin, type Deliver } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import type { Services } from "@src/services.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const RESULTS = new URL("proof-results.txt", import.meta.url);
const say = (...parts: unknown[]) => appendFileSync(RESULTS, `${parts.map((part) => typeof part === "string" ? part : JSON.stringify(part) ?? "undefined").join(" ")}\n`);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const base: Closing = { onlyIf: "not-closed", between: "nothing", heldCall: "skip", mark: "none", erase: "nothing" };
const waiting: Closing = { ...base, heldCall: "wait" };
const over: Closing = { ...base, onlyIf: "suspension-over" };
const unsent: Deliver = Object.assign(() => undefined, { required: () => undefined });

describe("T-052 E2b, later callers", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  const run = (sql: string, ...values: unknown[]) => suite.pool.query(sql, values);
  const close = (db: PoolClient, key: AccountKey, closing: Closing, deliver: Deliver = unsent) => closeAccount({ db, deliver, services }, key, closing);
  const account = async (id: string) => (await run(`SELECT status, install_hash IS NOT NULL AS phone,
    (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS signins FROM accounts WHERE id = $1`, id)).rows[0]!;
  const outcome = (work: Promise<unknown>) => work.then((value) => ({ value: value ?? "undefined" }), (error: Error & { status?: number; code?: string }) => ({ error: error.message, status: error.status, code: error.code }));
  const hold = async (sql: string, ...values: unknown[]) => {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query(sql, values);
    let open = true;
    return { client, done: async (end = "COMMIT") => { if (open) { open = false; await client.query(end); client.release(); } } };
  };
  // Whether some connection holds the account key exclusive now.
  const held = async (id: string) => (await run(`SELECT 1 FROM pg_locks l JOIN accounts a ON a.lock_seq = l.objid::bigint WHERE a.id = $1
    AND l.locktype = 'advisory' AND l.classid = 0 AND l.objsubid = 2 AND l.mode = 'ExclusiveLock' AND l.granted
    AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database())`, id)).rowCount;
  const waited = async (work: () => Promise<unknown>) => {
    await vi.waitFor(async () => expect((await run("SELECT 1 FROM pg_stat_activity WHERE application_name = current_setting('application_name') AND wait_event_type = 'Lock'")).rowCount).toBeGreaterThan(0), { timeout: 5_000 });
    await work();
  };

  beforeAll(async () => {
    writeFileSync(RESULTS, "");
    suite = await isolatedDatabase();
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config: suite.config, delivery: {
      event: async () => undefined, standard: () => undefined, warnEventRefused: () => undefined, missedCall: () => undefined,
    } } as unknown as Services;
  }, 30_000);
  beforeEach(() => undefined);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 30_000);

  it("A. the key after its lock was let go", async () => {
    // A1: the lock inside a savepoint that is rolled back.
    const one = await people.person();
    say("A1 savepoint rolled back, then closed:", await outcome(change(suite.pool, async (db, deliver) => {
      await db.query("SAVEPOINT s");
      const key = (await lockAccountForStatus(db, one.accountId))!;
      await db.query("ROLLBACK TO SAVEPOINT s");
      say("  A1 key held at the closing:", await held(one.accountId));
      return Boolean(await close(db, key, base, deliver));
    })), await account(one.accountId));
    // A2: key and client kept beyond the transaction, used after the commit (a forgotten await, an after-commit step).
    const two = await people.person();
    let kept: { db: PoolClient; key: AccountKey } | undefined;
    await change(suite.pool, async (db) => { kept = { db, key: (await lockAccountForStatus(db, two.accountId))! }; });
    say("A2 after the commit, with the same client object:", await outcome(close(kept!.db, kept!.key, base).then(Boolean)), "key held:", await held(two.accountId), await account(two.accountId));
    // A3: the same under a budget.
    const three = await people.person();
    await transactWithin(suite.pool, 3_000, async (db) => { kept = { db, key: (await lockAccountForStatus(db, three.accountId))! }; });
    say("A3 the same from transactWithin:", await outcome(close(kept!.db, kept!.key, base).then(Boolean)), await account(three.accountId));
    // A4: one raw client, two transactions.
    const four = await people.person();
    const raw = await suite.pool.connect();
    try {
      await raw.query("BEGIN");
      const key = (await lockAccountForStatus(raw, four.accountId))!;
      await raw.query("COMMIT");
      await raw.query("BEGIN");
      say("A4 raw client, second transaction:", await outcome(close(raw, key, base).then(Boolean)), "key held:", await held(four.accountId));
      await raw.query("COMMIT");
    } finally { raw.release(); }
    // A5: a raw client with no transaction at all: the lock ends with its own statement.
    const five = await people.person();
    const bare = await suite.pool.connect();
    try {
      const key = (await lockAccountForStatus(bare, five.accountId))!;
      say("A5 no transaction at all:", await outcome(close(bare, key, base).then(Boolean)), "key held:", await held(five.accountId), await account(five.accountId));
    } finally { bare.release(); }
    // A6: the pool gives the same raw connection to the next transaction.
    const six = await people.person();
    let first: AccountKey | undefined;
    const pids: number[] = [];
    await transact(suite.pool, async (db) => { first = (await lockAccountForStatus(db, six.accountId))!; pids.push((await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid); });
    for (let tries = 0; tries < 20 && pids[1] !== pids[0]; tries++) {
      await transact(suite.pool, async (db) => {
        pids[1] = (await db.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
        if (pids[1] === pids[0]) say("A6 same connection from the pool, next transaction:", await outcome(close(db, first!, base).then(Boolean)), await account(six.accountId));
      });
    }
    expect(pids[1]).toBe(pids[0]);
  });

  it("B. objects that are no key", async () => {
    const who = await people.person();
    await change(suite.pool, async (db) => {
      const key = (await lockAccountForStatus(db, who.accountId))!;
      const other = await people.person();
      const made: Record<string, () => unknown> = {
        "Object.create(key)": () => Object.create(key),
        "structuredClone(key)": () => structuredClone(key),
        "{ ...key }": () => ({ ...key }),
        "Object.assign(key, { accountId })": () => Object.assign(key, { accountId: other.accountId }),
        "a hand-written { accountId, db }": () => ({ accountId: other.accountId, db }),
        "undefined": () => undefined,
        "a Proxy": () => new Proxy(key, {}),
      };
      for (const [name, make] of Object.entries(made)) {
        await db.query("SAVEPOINT s");
        let value: unknown;
        try { value = make(); } catch (error) { say("B", name, "cannot be made:", (error as Error).message); continue; }
        const result = await outcome(close(db, value as never, base).then(Boolean));
        say("B", name, result, await outcome(db.query("SELECT status FROM accounts WHERE id = $1", [other.accountId]).then((r) => r.rows[0])));
        await db.query("ROLLBACK TO SAVEPOINT s");
      }
      throw new Error("undo");
    }).catch((error: Error) => { if (error.message !== "undo") throw error; });
  });

  it("C. 'suspension-over' against each change, while the closing waits for the row and while it waits for the sign-ins", async () => {
    const changes: Record<string, string> = {
      banned: "status = 'banned', suspended_until = NULL",
      lifted: "status = 'active', suspended_until = NULL, status_reason = NULL",
      prolonged: "suspended_until = now() + interval '1 day'",
      "made endless": "suspended_until = NULL",
      "suspended anew, short": "suspended_until = clock_timestamp() + interval '1500 milliseconds'",
      "suspended anew, over already": "suspended_until = now() - interval '1 second', status_reason = 'spam'",
      closed: "status = 'closed', closed_at = now(), install_hash = NULL, line_id = gen_random_uuid(), suspended_until = NULL, status_reason = NULL",
    };
    for (const at of ["the row", "the sign-ins"] as const) {
      for (const [name, set] of Object.entries(changes)) {
        const who = await people.person();
        await run("UPDATE accounts SET status = 'suspended', suspended_until = now() - interval '1 minute', status_reason = 'rules' WHERE id = $1", who.accountId);
        const lock = await hold(at === "the row" ? `UPDATE accounts SET ${set} WHERE id = $1` : "SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", who.accountId);
        const closing = outcome(change(suite.pool, async (db, deliver) => Boolean(await close(db, (await lockAccountForStatus(db, who.accountId))!, over, deliver))));
        await waited(async () => {
          if (at === "the sign-ins") await run(`UPDATE accounts SET ${set} WHERE id = $1`, who.accountId);
          await lock.done();
        });
        say(`C waits for ${at}, ${name}:`, await closing, await account(who.accountId));
      }
    }
    // The end passes while the closing waits for the row, and the holder changes nothing about the end.
    for (const [name, end] of [["the holder rolls back", "ROLLBACK"], ["the holder commits another column", "COMMIT"]] as const) {
      const who = await people.person();
      await run("UPDATE accounts SET status = 'suspended', suspended_until = clock_timestamp() + interval '600 milliseconds' WHERE id = $1", who.accountId);
      const lock = await hold("UPDATE accounts SET receive_calls = NOT receive_calls WHERE id = $1", who.accountId);
      const closing = outcome(change(suite.pool, async (db, deliver) => Boolean(await close(db, (await lockAccountForStatus(db, who.accountId))!, over, deliver))));
      await delay(1_000);
      await lock.done(end);
      say(`C the end passes during the wait, ${name}:`, await closing, await account(who.accountId));
    }
  });

  it("D. the budget's mark", async () => {
    const seen: PoolClient[] = [];
    const caps = { statementCapMs: 1_500, lockCapMs: 1_000 };
    await transactWithin(suite.pool, 3_000, async (db) => { seen.push(db); say("D transactWithin:", hasLockBudget(db)); });
    await change(suite.pool, async (db) => { say("D change with a number:", hasLockBudget(db)); }, 3_000);
    await changeWithin(suite.pool, { ms: 3_000, caps, release: async () => undefined }, async (db) => { say("D changeWithin:", hasLockBudget(db)); });
    await change(suite.pool, async (db) => { say("D change without:", hasLockBudget(db)); });
    await change(suite.pool, async (db) => { say("D change with options:", hasLockBudget(db)); }, { statementTimeoutMs: 700 });
    // The raw connection under the budgeted one, given out again.
    const raw = Object.getPrototypeOf(seen[0]) as PoolClient;
    let again = 0;
    for (let tries = 0; tries < 20; tries++) {
      const client = await suite.pool.connect();
      if (client === raw) { again++; say("D the same raw client again:", hasLockBudget(client)); }
      client.release();
      if (again) break;
    }
    expect(again).toBe(1);
    // A wrapper round a budgeted client (as a test or a tracer makes one).
    const who = await people.person();
    say("D a wrapper round a budgeted client:", await outcome(transactWithin(suite.pool, 10_000, async (db) => {
      const wrapped = Object.create(db) as PoolClient;
      say("  mark seen:", hasLockBudget(wrapped));
      return Boolean(await close(wrapped, (await lockAccountForStatus(wrapped, who.accountId))!, waiting));
    })));
  });

  it("E. the wait in a transaction with a statement cap, and what is left at `undefined`", async () => {
    const call = await people.friendCall("accepted");
    const row = await hold("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", call.id);
    const started = Date.now();
    say("E wait with statementTimeoutMs 700:", await outcome(change(suite.pool, async (db, deliver) =>
      Boolean(await close(db, (await lockAccountForStatus(db, call.caller.accountId))!, waiting, deliver)), { statementTimeoutMs: 700 })), `${Date.now() - started} ms`, await account(call.caller.accountId));
    await row.done();
    for (const status of ["active", "suspended", "banned"]) {
      const who = await people.person();
      await run("UPDATE accounts SET status = $2 WHERE id = $1", who.accountId, status);
      const result = await change(suite.pool, async (db, deliver) => close(db, (await lockAccountForStatus(db, who.accountId))!, over, deliver));
      say(`E 'suspension-over' on ${status}, committed:`, result ?? "undefined", await account(who.accountId));
    }
  });
});
