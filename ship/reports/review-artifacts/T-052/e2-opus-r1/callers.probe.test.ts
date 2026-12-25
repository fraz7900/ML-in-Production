// Fresh Opus, round 1 of T-052 E2: the callers that come later, played against the unchanged function at fa3b50b8.
// Writes what happens to callers-results.txt; asserts only that each situation was really reached.
import { createHash, randomUUID } from "node:crypto";
import { appendFileSync, writeFileSync } from "node:fs";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "@src/app.js";
import { closeAccount, type Closing } from "@src/auth/close-account.js";
import { transactWithin } from "@src/budget.js";
import { lockAccountForStatus } from "@src/db.js";
import { change, type Deliver } from "@src/delivery.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia, tableLock } from "@src/pair-lock-harness.js";
import type { Services } from "@src/services.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

const RESULTS = new URL("callers-results.txt", import.meta.url);
const say = (...parts: unknown[]) => appendFileSync(RESULTS, `${parts.map((part) => typeof part === "string" ? part : JSON.stringify(part)).join(" ")}\n`);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const base: Closing = { onlyIf: "not-closed", between: "nothing", heldCall: "skip", mark: "none", erase: "nothing" };
const waiting: Closing = { ...base, heldCall: "wait" };
const LIMITS = "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement";

describe("T-052 E2, later callers", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let services: Services;
  let sent: string[] = [];
  const run = (sql: string, ...values: unknown[]) => suite.pool.query(sql, values);
  const close = (db: PoolClient, deliver: Deliver, id: string, closing: Closing) => closeAccount({ db, deliver, services }, id, closing);
  const account = async (id: string) => (await run(`SELECT status, install_hash IS NOT NULL AS phone,
    (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS signins FROM accounts WHERE id = $1`, id)).rows[0]!;
  const outcome = (work: Promise<unknown>) => work.then((value) => ({ value }), (error: Error & { status?: number; code?: string }) => ({ error: error.message, status: error.status, code: error.code }));
  const hold = async (sql: string, ...values: unknown[]) => {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query(sql, values);
    let open = true;
    return { client, done: async (end = "COMMIT") => { if (open) { open = false; await client.query(end); client.release(); } } };
  };
  beforeAll(async () => {
    writeFileSync(RESULTS, "");
    suite = await isolatedDatabase();
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config, delivery: {
      event: async (accounts: string[], body: { type: string }) => { sent.push(`${body.type} ${accounts.length}`); },
      standard: () => { sent.push("push"); }, warnEventRefused: () => undefined, missedCall: () => undefined,
    } } as unknown as Services;
  }, 30_000);
  beforeEach(() => { sent = []; });
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 30_000);

  it("A. a caller that forgets the account key, beside a friend request and a ring that are under way", async () => {
    for (const withKey of [true, false]) {
      const [target, other] = [await people.person(), await people.person()];
      const table = await hold(tableLock("friend_requests"));
      const asking = Promise.resolve(people.send("POST", "/v1/friend-requests", other, { to: target.accountId, introPromptId: "new_here" }));
      await vi.waitFor(async () => expect((await run("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))",
        (table.client as unknown as { processID: number }).processID)).rowCount).toBe(1));
      // The closing has read "no open request" before the request is stored: its statement does not wait for the row.
      const closing = change(suite.pool, async (db, deliver) => {
        if (withKey) await lockAccountForStatus(db, target.accountId);
        return close(db, deliver, target.accountId, base);
      });
      await delay(300);
      await table.done();
      const reply = await asking;
      await closing;
      const left = await run("SELECT status FROM friend_requests WHERE recipient = $1", target.accountId);
      say("A friend request beside a closing,", withKey ? "with the account key:" : "WITHOUT the account key:", `request answered ${reply.statusCode},`, "account", await account(target.accountId), "requests left", left.rows);
    }
    for (const withKey of [true, false]) {
      const [other, target] = [await people.person(), await people.person()];
      const friendshipId = await people.enabled(other, target);
      // The ring has its keys and stops at its first write of `calls`; the closing reads calls after its own update.
      const table = await hold(tableLock("calls"));
      const ringing = Promise.resolve(people.send("POST", "/v1/calls", other, { friendshipId }));
      await vi.waitFor(async () => expect((await run("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND $1 = ANY(pg_blocking_pids(pid))",
        (table.client as unknown as { processID: number }).processID)).rowCount).toBe(1));
      let release: () => void = () => undefined;
      const paused = new Promise<void>((resolve) => { release = resolve; });
      const closing = change(suite.pool, async (db, deliver) => {
        if (withKey) await lockAccountForStatus(db, target.accountId);
        const result = await close(db, deliver, target.accountId, base).catch((error: unknown) => { throw error; });
        await paused;
        return result;
      });
      await delay(300);
      release();
      await outcome(withKey ? Promise.resolve() : closing);
      await table.done();
      const reply = await ringing;
      const ended = await outcome(closing);
      const calls = await run("SELECT state FROM calls WHERE callee = $1", target.accountId);
      say("A ring beside a closing,", withKey ? "with the account key:" : "WITHOUT the account key:", `ring answered ${reply.statusCode},`, "closing", ended, "account", await account(target.accountId), "calls", calls.rows);
    }
  });

  let tries = 0;
  it("B. the loop at the end of a suspension: a ban by plain SQL after the loop judged the account", async () => {
    const who = await people.person();
    const installId = randomUUID();
    await run("UPDATE accounts SET install_hash = $2, status = 'suspended', suspended_until = now() - interval '1 minute', status_reason = 'spam' WHERE id = $1",
      who.accountId, createHash("sha256").update(installId).digest("hex"));
    const register = () => people.send("POST", "/v1/accounts", undefined, { installId, handle: `loop_${"abc"[tries++]!}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    const before = (await register()).statusCode;
    const result = await change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, who.accountId);
      const { rows } = await db.query("SELECT status, suspended_until <= now() AS over FROM accounts WHERE id = $1", [who.accountId]);
      expect(rows[0]).toEqual({ status: "suspended", over: true });
      // README line 292, word for word; it takes no key.
      await run("UPDATE accounts SET status = 'banned', suspended_until = NULL WHERE id = $1", who.accountId);
      return close(db, deliver, who.accountId, base);
    });
    say("B phone of a suspended account registers:", before, "| closed although banned meanwhile:", result !== undefined, await account(who.accountId), "| the banned phone registers again:", (await register()).statusCode);
  });

  it("C. a caller whose row lacks profile_set (a SELECT without the column; one<T>() checks nothing)", async () => {
    for (const status of ["active", "suspended", "banned"]) {
      const who = await people.person();
      await run("UPDATE accounts SET status = $2 WHERE id = $1", who.accountId, status);
      const row = (await run("SELECT id, status FROM accounts WHERE id = $1", who.accountId)).rows[0] as { id: string; profile_set: boolean };
      const result = await change(suite.pool, async (db, deliver) => {
        await lockAccountForStatus(db, who.accountId);
        return close(db, deliver, who.accountId, { ...base, onlyIf: { activeWithProfileSet: row.profile_set } });
      });
      say(`C onlyIf { activeWithProfileSet: undefined }, ${status}:`, result ? "CLOSED" : "not closed", await account(who.accountId));
    }
  });

  it("D. a caller that takes `undefined` for an answer and commits", async () => {
    for (const [status, onlyIf] of [["suspended", { activeWithProfileSet: false }], ["active", { activeWithProfileSet: true }]] as const) {
      const who = await people.person();
      await run("UPDATE accounts SET status = $2 WHERE id = $1", who.accountId, status);
      const result = await change(suite.pool, async (db, deliver) => {
        await lockAccountForStatus(db, who.accountId);
        return close(db, deliver, who.accountId, { ...base, onlyIf });
      });
      say(`D nothing matched (${status}):`, result ?? "undefined", await account(who.accountId));
    }
  });

  it("E. a savepoint round the closing", async () => {
    const call = await people.friendCall("ringing");
    await people.askFriend(await people.person(), call.caller);
    sent = [];
    const row = await hold("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", call.id);
    let after: unknown;
    let error: unknown;
    await change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, call.caller.accountId);
      await db.query("SET LOCAL statement_timeout = '700ms'; SET LOCAL lock_timeout = '9s'");
      await db.query("SAVEPOINT s");
      error = await outcome(close(db, deliver, call.caller.accountId, waiting));
      await db.query("ROLLBACK TO SAVEPOINT s");
      after = (await db.query(LIMITS)).rows[0];
    });
    await row.done();
    await delay(100);
    say("E savepoint:", error, "limits after", after as object, "account", await account(call.caller.accountId), "| events sent although rolled back:", sent);
    // A longer limit: 5 s, then the old one is back after the savepoint.
    const second = await hold("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", call.id);
    const started = Date.now();
    await change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, call.caller.accountId);
      await db.query("SAVEPOINT s");
      error = await outcome(close(db, deliver, call.caller.accountId, waiting));
      await db.query("ROLLBACK TO SAVEPOINT s");
      after = (await db.query(LIMITS)).rows[0];
    });
    await second.done();
    say("E savepoint, limits of the pool:", error, `after ${Math.round((Date.now() - started) / 100) / 10} s,`, "limits after", after as object);
  });

  it("F. the wait: several holders one after the other, no limits at all, no live call", async () => {
    const call = await people.friendCall("accepted");
    const first = await hold("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", call.id);
    const next = await suite.pool.connect();
    await next.query("BEGIN");
    const queued = next.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call.id]);
    await delay(100);
    const started = Date.now();
    const closing = outcome(change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, call.caller.accountId);
      return close(db, deliver, call.caller.accountId, waiting);
    }));
    await delay(3_000);
    await first.done();
    await queued;
    const result = await closing;
    const took = Date.now() - started;
    await next.query("COMMIT");
    next.release();
    say("F two holders, 3 s and then on:", result, `${took} ms`, await account(call.caller.accountId), "sent", sent);
    expect(took).toBeGreaterThan(4_800);
    for (const set of ["SET LOCAL statement_timeout = 0; SET LOCAL lock_timeout = 0", "SET LOCAL statement_timeout = '2h'", "SELECT 1"]) {
      const who = await people.person();
      let after: unknown;
      const free = await outcome(change(suite.pool, async (db, deliver) => {
        await lockAccountForStatus(db, who.accountId);
        await db.query(set);
        await close(db, deliver, who.accountId, waiting);
        after = (await db.query(LIMITS)).rows[0];
      }));
      say("F limits before:", set, "| afterwards:", after as object, free);
    }
    const again = await hold("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", call.id);
    const from = Date.now();
    const endless = await outcome(change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, call.caller.accountId);
      await db.query("SET LOCAL statement_timeout = 0; SET LOCAL lock_timeout = 0");
      return close(db, deliver, call.caller.accountId, waiting);
    }));
    say("F no limits at all, held call:", endless, `${Date.now() - from} ms`);
    await again.done();
  });

  it("G. a caller with a lock budget, without any live call", async () => {
    for (const [budget, spent] of [[10_000, 0], [5_400, 0], [5_400, 700], [5_000, 0], [1_000, 0]] as const) {
      const who = await people.person();
      const result = await outcome(transactWithin(suite.pool, budget, async (db) => {
        await lockAccountForStatus(db, who.accountId);
        await delay(spent);
        return Boolean(await close(db, Object.assign(() => undefined, { required: () => undefined }), who.accountId, waiting));
      }));
      say(`G budget ${budget} ms, ${spent} ms spent before:`, result);
    }
    const who = await people.person();
    const capped = await outcome(transactWithin(suite.pool, 10_000, async (db) => {
      await lockAccountForStatus(db, who.accountId);
      return Boolean(await close(db, Object.assign(() => undefined, { required: () => undefined }), who.accountId, waiting));
    }, { statementCapMs: 1_500, lockCapMs: 1_000 }));
    say("G budget 10000 ms with caps:", capped);
  });

  it("H. what the holder did while the closing waited", async () => {
    const gone = await people.friendCall("accepted");
    const ends = await hold("UPDATE calls SET state = 'ended' WHERE id = $1", gone.id);
    sent = [];
    const closing = change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, gone.caller.accountId);
      return Boolean(await close(db, deliver, gone.caller.accountId, waiting));
    });
    await delay(300);
    await ends.done();
    say("H the holder ended the call:", await closing, await account(gone.caller.accountId), "sent", sent);
    const ring = await people.friendCall("ringing");
    const runsOut = await hold("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", ring.id);
    sent = [];
    const second = outcome(change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, ring.caller.accountId);
      return Boolean(await close(db, deliver, ring.caller.accountId, waiting));
    }));
    await delay(300);
    await people.ringOut(runsOut.client, ring.id);
    await runsOut.done();
    const result = await second;
    say("H the ring ran out while waited for:", result, (await run("SELECT state FROM calls WHERE id = $1", ring.id)).rows, "sent", sent);
  });
});
