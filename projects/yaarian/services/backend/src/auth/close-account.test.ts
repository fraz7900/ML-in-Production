// T-052 E2: the one closing, alone, for each caller of its table, and beside a friend request, a block and a ring.
import { randomBytes, randomUUID } from "node:crypto";

import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, onTestFinished, vi } from "vitest";

import { buildApp } from "../app.js";
import { transactWithin } from "../budget.js";
import { lockAccountForStatus, transact } from "../db.js";
import { change, Delivery, type Deliver } from "../delivery.js";
import { idleMedia, tableLock, type ParkTable } from "../pair-lock-harness.js";
import type { Services } from "../services.js";
import { callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { closeAccount, type Closing } from "./close-account.js";

const today: Closing = { onlyIf: "not-closed", between: "nothing", heldCall: "skip", mark: "none", erase: "nothing" };
const waiting: Closing = { ...today, heldCall: "wait" };
const limits = "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement";

describe.skipIf(skipDbTests)("T-052 E2: one function closes an account (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let sent: string[] = [];
  let services: Services;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia });
    people = callPeople(app, suite.pool);
    services = { pool: suite.pool, config: suite.config, delivery: {
      event: async (accounts: string[], body: { type: string }) => { sent.push(`${body.type} ${accounts.join()}`); },
      standard: () => undefined, warnEventRefused: () => undefined,
    } } as unknown as Services;
  }, 20_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 20_000);

  const close = (db: PoolClient, deliver: Deliver, id: string, closing: Closing) =>
    closeAccount({ db, deliver, services }, id, closing);
  // As a caller does it: the account key, then the closing. `before` runs in the same transaction.
  const closed = (id: string, closing: Closing = today, before: (db: PoolClient) => Promise<unknown> = async () => undefined) =>
    change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, id);
      await before(db);
      return close(db, deliver, id, closing);
    });
  const account = async (id: string) => (await suite.pool.query(`SELECT status, closed_at, install_hash, line_id,
    suspended_until, status_reason, (SELECT count(*)::int FROM sessions WHERE account_id = $1) AS sessions
    FROM accounts WHERE id = $1`, [id])).rows[0]!;
  // A ringing call of the person, a friend request they received and a talk request they made.
  const busy = async () => {
    const call = await people.friendCall("ringing");
    const [asker, asked] = [await people.person(), await people.person()];
    const request = await people.askFriend(asker, call.caller);
    const talk = `treq_${randomBytes(16).toString("base64url")}`;
    await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id,
      idempotency_key, created_at, expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', $4, now(),
      now() + interval '4 minutes')`, [talk, call.caller.accountId, asked.accountId, randomUUID()]);
    sent = [];
    return { id: call.caller.accountId, other: call.callee, asker, asked, call: call.id, request: request.id, talk };
  };
  const states = async (of: Awaited<ReturnType<typeof busy>>) => (await suite.pool.query(`SELECT
    (SELECT state FROM calls WHERE id = $1) AS call, (SELECT status FROM friend_requests WHERE id = $2) AS request,
    (SELECT status FROM talk_requests WHERE id = $3) AS talk`, [of.call, of.request, of.talk])).rows[0]!;
  const untouched = { call: "ringing", request: "pending", talk: "pending" };
  const ended = { call: "cancelled", request: "declined", talk: "withdrawn_closed" };
  const holdCall = async (id: string) => {
    const client = await suite.pool.connect();
    await client.query("BEGIN");
    await client.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [id]);
    let held = true;
    const release = async () => { if (held) { held = false; await client.query("COMMIT"); client.release(); } };
    onTestFinished(release);
    return release;
  };
  // Somebody waits for the key A(x) of `id` in this mode, as pg_locks shows it.
  const keyWaited = (id: string, mode: "ShareLock" | "ExclusiveLock") => vi.waitFor(async () => expect(
    (await suite.pool.query(`SELECT 1 FROM pg_locks l JOIN accounts a ON a.lock_seq = l.objid::bigint WHERE a.id = $1
      AND l.locktype = 'advisory' AND l.classid = 0 AND l.objsubid = 2
      AND l.database = (SELECT oid FROM pg_database WHERE datname = current_database()) AND l.mode = $2 AND NOT l.granted`,
    [id, mode])).rowCount).toBe(1), { timeout: 4_000 });

  it.each([
    ["registration that replaces", { heldCall: "skip", onlyIf: { activeWithProfileSet: false } }],
    ["recovery by email", { heldCall: "skip", onlyIf: { activeWithProfileSet: false } }],
    ["deletion by the person", { heldCall: "wait", onlyIf: "not-closed" }],
    ["staff command", { heldCall: "wait", onlyIf: "not-closed" }],
    ["end of a suspension", { heldCall: "skip", onlyIf: "not-closed" }],
  ] as const)("%s: one act, the account and everything open ends", async (_, row) => {
    const of = await busy();
    expect((await account(of.id)).line_id).toBeNull();
    const result = await closed(of.id, { ...today, ...row });
    const stored = await account(of.id);
    expect(stored).toMatchObject({ status: "closed", install_hash: null, line_id: result!.lineId, sessions: 0 });
    expect(stored.closed_at).toBeInstanceOf(Date);
    expect(await states(of)).toEqual(ended);
    // The closed account is told nothing of its requests; a cancelled call is told to both, as a hang-up is.
    expect([...sent].sort()).toEqual([`call.cancelled ${of.id}`, `call.cancelled ${of.other.accountId}`,
      `friend.request.updated ${of.asker.accountId}`, `talk.request.updated ${of.asked.accountId}`].sort());
  });

  it("closes a suspended account with an end and a reason, and only once, also for two at the same time", async () => {
    const { accountId } = await people.person();
    await suite.pool.query(`UPDATE accounts SET status = 'suspended', status_reason = 'spam',
      suspended_until = now() + interval '1 day' WHERE id = $1`, [accountId]);
    expect(await closed(accountId, { ...today, onlyIf: { activeWithProfileSet: false } })).toBeUndefined();
    expect(await account(accountId)).toMatchObject({ status: "suspended", status_reason: "spam" });
    const second = await people.whileHeld(async (db) => {
      await lockAccountForStatus(db as PoolClient, accountId);
      await close(db as PoolClient, Object.assign(() => undefined, { required: () => undefined }), accountId, today);
    }, () => closed(accountId), async () => {
      await keyWaited(accountId, "ExclusiveLock");
      expect((await account(accountId)).status).toBe("suspended");
    });
    expect(second).toBeUndefined();
    const stored = await account(accountId);
    expect(stored).toMatchObject({ status: "closed", suspended_until: null, status_reason: null });
    expect(await closed(accountId)).toBeUndefined();
    expect((await account(accountId)).closed_at).toEqual(stored.closed_at);
  });

  it("runs `between` with the row closed and nothing ended, and its error goes up and undoes all", async () => {
    const of = await busy();
    const failure = new Error("between");
    let seen: unknown;
    await expect(change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, of.id);
      await close(db, deliver, of.id, { ...today, between: async (lineId) => {
        seen = (await db.query(`SELECT status, line_id = $2 AS line, (SELECT state FROM calls WHERE id = $3) AS call,
          (SELECT status FROM friend_requests WHERE id = $4) AS request FROM accounts WHERE id = $1`,
        [of.id, lineId, of.call, of.request])).rows[0];
        throw failure;
      } });
    })).rejects.toBe(failure);
    expect(seen).toEqual({ status: "closed", line: true, call: "ringing", request: "pending" });
    expect([(await account(of.id)).status, (await account(of.id)).sessions, await states(of), sent])
      .toEqual(["active", 1, untouched, []]);
  });

  it("leaves the old account as it was, and sends nothing, when a replacement meets a taken handle", async () => {
    const of = await busy();
    const taken = await people.person();
    const { handle } = (await suite.pool.query("SELECT handle FROM accounts WHERE id = $1", [taken.accountId])).rows[0]!;
    const replace = await people.closing({ accountId: of.id } as Person, handle);
    const event = vi.spyOn(Delivery.prototype, "event");
    const push = vi.spyOn(Delivery.prototype, "standard");
    onTestFinished(() => { event.mockRestore(); push.mockRestore(); });
    expect((await replace()).statusCode).toBe(409);
    expect(await account(of.id)).toMatchObject({ status: "active", sessions: 1 });
    expect([await states(of), event.mock.calls, push.mock.calls]).toEqual([untouched, [], []]);
  });

  it("skips a call whose row is held, and ends the rest", async () => {
    const of = await busy();
    await holdCall(of.call);
    expect(await closed(of.id)).toBeDefined();
    expect(await states(of)).toEqual({ ...ended, call: "ringing" });
  });

  it("waits for a held call, ends it, and puts the limits back as they were", async () => {
    const of = await busy();
    const release = await holdCall(of.call);
    let after: unknown;
    const closing = change(suite.pool, async (db, deliver) => {
      await lockAccountForStatus(db, of.id);
      await db.query("SET LOCAL lock_timeout = '7s'; SET LOCAL statement_timeout = '9s'");
      await close(db, deliver, of.id, waiting);
      after = (await db.query(limits)).rows[0];
    });
    await vi.waitFor(async () => expect((await suite.pool.query(
      "SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE '%FROM calls%FOR UPDATE'")).rowCount).toBe(1));
    expect((await account(of.id)).status).toBe("active");
    await release();
    await closing;
    expect([await states(of), after]).toEqual([ended, { lock: "7s", statement: "9s" }]);
  });

  it.each([
    ["5 s of a longer limit", "SELECT 1", 4_500, 8_000],
    ["no longer than a shorter lock_timeout", "SET LOCAL lock_timeout = '300ms'", 250, 2_000],
    ["no longer than a shorter statement_timeout", "SET LOCAL statement_timeout = '600ms'", 250, 2_000],
  ])("waits %s, then answers 503 with nothing stored", async (_, set, least, most) => {
    const of = await busy();
    await holdCall(of.call);
    const started = Date.now();
    await expect(closed(of.id, waiting, (db) => db.query(set))).rejects.toMatchObject({ status: 503 });
    const took = Date.now() - started;
    expect(took).toBeGreaterThan(least);
    expect(took).toBeLessThan(most);
    expect([(await account(of.id)).status, (await account(of.id)).sessions, await states(of), sent])
      .toEqual(["active", 1, untouched, []]);
  });

  it("refuses to wait under a lock budget that would outlast its own limit, and keeps a shorter one", async () => {
    const of = await busy();
    const under = (budget: number) => transactWithin(suite.pool, budget, async (db) => {
      await lockAccountForStatus(db, of.id);
      return close(db, Object.assign(() => undefined, { required: () => undefined }), of.id, waiting);
    });
    await expect(under(20_000)).rejects.toThrow("without a lock budget");
    expect(await states(of)).toEqual(untouched);
    await holdCall(of.call);
    await expect(under(600)).rejects.toMatchObject({ status: 503 });
    expect((await account(of.id)).status).toBe("active");
  });

  // The act of the other person toward the account that is being closed, and the table its write is parked on.
  const acts = {
    "a friend request": async () => {
      const [target, other] = [await people.person(), await people.person()];
      return { target, table: "friend_requests" as ParkTable, late: 404,
        act: () => people.send("POST", "/v1/friend-requests", other, { to: target.accountId, introPromptId: "new_here" }) };
    },
    "a block": async () => {
      const [target, other] = [await people.person(), await people.person()];
      return { target, table: "blocks" as ParkTable, late: 204, act: () => people.block(other, target) };
    },
    "a ring": async () => {
      const [other, target] = [await people.person(), await people.person()];
      const friendshipId = await people.enabled(other, target);
      return { target, table: "calls" as ParkTable, late: 404,
        act: () => people.send("POST", "/v1/calls", other, { friendshipId }) };
    },
  };
  const open = async (id: string) => (await suite.pool.query(`SELECT
    (SELECT count(*) FROM calls WHERE state IN ('ringing', 'accepted') AND $1 IN (caller, callee))::int AS calls,
    (SELECT count(*) FROM friend_requests WHERE status = 'pending' AND $1 IN (sender, recipient))::int AS requests`,
  [id])).rows[0]!;

  it.each(["a friend request", "a block", "a ring"] as const)("the closing first: %s waits and finds it closed", async (name) => {
    const { target, act, late } = await acts[name]();
    const reply = await people.whileHeld(async (db) => {
      await lockAccountForStatus(db as PoolClient, target.accountId);
      await close(db as PoolClient, Object.assign(() => undefined, { required: () => undefined }), target.accountId, today);
    }, act, () => keyWaited(target.accountId, "ShareLock"));
    expect(reply.statusCode, reply.body).toBe(late);
    expect(await open(target.accountId)).toEqual({ calls: 0, requests: 0 });
  });

  it.each(["a friend request", "a block", "a ring"] as const)("%s first: the closing waits and ends what it made", async (name) => {
    const { target, table, act } = await acts[name]();
    let closing: Promise<unknown> = Promise.resolve();
    const reply = await people.whileHeld((db) => db.query(tableLock(table)), act, async () => {
      closing = closed(target.accountId);
      await keyWaited(target.accountId, "ExclusiveLock");
    });
    await closing;
    expect(reply.statusCode, reply.body).toBeLessThan(300);
    expect([(await account(target.accountId)).status, await open(target.accountId)]).toEqual(["closed", { calls: 0, requests: 0 }]);
  });
});
