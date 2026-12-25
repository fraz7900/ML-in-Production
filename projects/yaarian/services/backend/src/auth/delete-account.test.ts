// T-052 E4: `DELETE /v1/account`. What others see of it is compared with a block in staff/decide.test.ts.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../app.js";
import { Delivery } from "../delivery.js";
import { HttpError } from "../http.js";
import { RateLimiter } from "../limits.js";
import { idleMedia } from "../pair-lock-harness.js";
import { ban, lift, suspend } from "../staff/decide.js";
import { againOn503, callPeople, type Person } from "../test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";

it("allows ten tries an hour, counted for one account", async () => {
  let count = 10;
  const redis = { eval: vi.fn(async () => count++) };
  const limiter = new RateLimiter(redis as never, "t");
  await limiter.check("accountDeletion", "acct_a");
  await expect(limiter.check("accountDeletion", "acct_a")).rejects.toMatchObject({ status: 429 });
  expect(redis.eval).toHaveBeenLastCalledWith(expect.any(String), 1, expect.stringContaining("t:limit:accountDeletion:"), 3_600);
});

describe.skipIf(skipDbTests)("deleting one's own account (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const logged: string[] = [];
  const sql = async (text: string, args: unknown[] = []) => (await suite.pool.query(text, args)).rows;
  const RULES = { reason: "rules", until: "until_lifted" } as const;
  const staff = () => ({ pool: suite.pool, delivery: new Delivery(undefined) });

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    suite = await isolatedDatabase();
    app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: idleMedia,
      maintenance: true, log: (line) => logged.push(line) });
    await app.ready();
    people = callPeople(app, suite.pool);
  }, 60_000);
  afterAll(async () => {
    await app?.close();
    await suite?.close();
    vi.restoreAllMocks();
  }, 20_000);

  const two = async (): Promise<[Person, Person]> => [await people.person(), await people.person()];
  const remove = (who: Person) => people.send("DELETE", "/v1/account", who);
  const status = async (who: Person) => (await sql("SELECT status FROM accounts WHERE id = $1", [who.accountId]))[0].status;
  const rows = (who: Person) => sql(`SELECT asked_at, due_at, sign_in_kept_until AS until FROM account_erasures
    WHERE account_id = $1`, [who.accountId]);
  const signIns = async (who: Person) => (await sql("SELECT 1 FROM sessions WHERE account_id = $1", [who.accountId])).length;
  const anotherSignIn = async (who: Person, end: string) => {
    const token = `yr1_${newOpaqueId("acct").slice(-32).padEnd(43, "a")}`;
    await sql(`INSERT INTO sessions VALUES (encode(sha256(convert_to($1, 'UTF8')), 'hex'), $2, now() + $3::interval)`,
      [token, who.accountId, end]);
    return { ...who, sessionToken: token };
  };

  it("closes the account, says until when it is erased, and says it again to the same sign-in only", async () => {
    const who = await people.person();
    const [other, ended] = [await anotherSignIn(who, "1 day"), await anotherSignIn(who, "-1 day")];
    expect((await people.send("DELETE", "/v1/account", who, { sure: true })).statusCode).toBe(400);
    logged.length = 0;
    const first = await remove(who);
    expect([first.statusCode, first.headers["cache-control"]]).toEqual([200, "no-store"]);
    const [row] = await rows(who);
    expect(first.json()).toEqual({ eraseBy: row.due_at.toISOString() });
    expect([row.due_at - row.asked_at, row.until - row.asked_at]).toEqual([30 * 86_400_000, 86_400_000]);
    expect([await status(who), await signIns(who)]).toEqual(["closed", 0]);
    // The route's ordinary line and nothing else.
    expect(logged.map((line) => JSON.parse(line).route)).toEqual(["/v1/account"]);
    expect(logged.join()).not.toContain(who.accountId);
    expect((await remove(who)).json()).toEqual(first.json());
    for (const by of [other, ended, await people.person().then((one) => ({ ...one, sessionToken: `yr1_${"b".repeat(43)}` }))]) {
      expect((await remove(by)).statusCode).toBe(401);
    }
    for (const url of ["/v1/me/profile", "/v1/account/status", "/v1/friendships"]) {
      expect((await people.send("GET", url, who)).statusCode).toBe(401);
    }
    await sql("UPDATE account_erasures SET sign_in_kept_until = now() WHERE account_id = $1", [who.accountId]);
    expect((await remove(who)).statusCode).toBe(401);
    for (const decision of [await suspend(staff(), "s1", who.accountId, RULES), await ban(staff(), "s1", who.accountId, RULES),
      await lift(staff(), "s1", who.accountId)]) expect(decision).toEqual({ answer: "no_living_account" });
  });

  it("keeps a suspended account and its phone refused, ends what is open, and a lift closes it for good", async () => {
    const { caller: gone, callee: friend, id } = await people.friendCall("accepted");
    const asker = await people.person();
    await people.askFriend(asker, gone);
    const register = await people.closing(gone);
    // As an operator's plain SQL would leave it: suspended, with a request and a call still open.
    await sql("UPDATE accounts SET status = 'suspended', status_reason = 'spam' WHERE id = $1", [gone.accountId]);
    expect((await remove(gone)).statusCode).toBe(200);
    const stored = () => sql(`SELECT status, status_reason, install_hash IS NOT NULL AS phone FROM accounts WHERE id = $1`,
      [gone.accountId]);
    expect(await stored()).toEqual([{ status: "suspended", status_reason: "spam", phone: true }]);
    expect([await signIns(gone), (await rows(gone)).length]).toEqual([0, 1]);
    expect((await sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state).toBe("ended");
    expect((await sql("SELECT status FROM friend_requests WHERE sender = $1", [asker.accountId]))[0].status).toBe("declined");
    expect((await remove(gone)).statusCode).toBe(200);
    expect((await register()).statusCode).toBe(403);
    // A mistaken suspension is undone for the phone; the deletion is not.
    const before = (await people.send("GET", "/v1/friendships", friend)).body;
    // The lift closes the row and ends nothing: at this moment there is nothing left to end.
    expect([await signIns(gone), await sql(`SELECT 1 FROM friend_requests WHERE status = 'pending' AND $1 IN (sender, recipient)
      UNION ALL SELECT 1 FROM talk_requests WHERE status = 'pending' AND $1 IN (requester, recipient)
      UNION ALL SELECT 1 FROM calls WHERE state IN ('ringing', 'accepted') AND $1 IN (caller, callee)`, [gone.accountId])])
      .toEqual([0, []]);
    expect(await lift(staff(), "s1", gone.accountId)).toEqual({ answer: "done" });
    expect(await status(gone)).toBe("closed");
    expect((await people.send("GET", "/v1/friendships", friend)).body).toBe(before);
    expect((await people.send("GET", `/v1/profiles/${gone.accountId}`, friend)).statusCode).toBe(404);
    expect((await register()).statusCode).toBe(201);
    expect((await sql("SELECT action FROM staff_log WHERE account_id = $1", [gone.accountId]))).toEqual([{ action: "lift" }]);
    expect(await lift(staff(), "s1", gone.accountId)).toEqual({ answer: "no_living_account" });
  });

  it("lets the phone register as for the first time, with the old handle still taken, and keeps reports", async () => {
    const [gone, by] = await two();
    const report = newOpaqueId("rpt");
    await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until)
      VALUES ($1, $2, $3, 'profile', 'other', now(), now() + interval '30 days'),
      ($4, $3, $2, 'profile', 'other', now(), now() + interval '30 days')`, [report, by.accountId, gone.accountId, newOpaqueId("rpt")]);
    const reports = () => sql("SELECT * FROM reports WHERE $1 IN (reporter, target) ORDER BY id", [gone.accountId]);
    const kept = await reports();
    const [sameName, newName] = [await people.closing(gone, gone.handle), await people.closing(gone)];
    expect((await remove(gone)).statusCode).toBe(200);
    expect(await reports()).toEqual(kept);
    expect((await sameName()).statusCode).toBe(409);
    // The second `closing` set the phone's hash, which the deletion has emptied: no question about an old account.
    expect((await newName()).statusCode).toBe(201);
    const closed = buildApp({ config: { ...suite.config, INVITATION_REQUIRED: true }, pool: suite.pool,
      redisPrefix: suite.redisPrefix, media: idleMedia, log: () => undefined });
    await closed.ready();
    const unasked = await closed.inject({ method: "POST", url: "/v1/accounts", payload: { installId: crypto.randomUUID(),
      handle: "no_code", clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    expect(unasked.json()).toEqual({ error: "invitation_required" });
    await closed.close();
  });

  it("never answers a deletion that happened with the rate limit", async () => {
    const who = await people.person();
    const limited = () => vi.mocked(RateLimiter.prototype.check).mockRejectedValueOnce(new HttpError(429, "rate_limited"));
    limited();
    expect((await remove(who)).statusCode).toBe(429);
    expect([await status(who), (await rows(who)).length]).toEqual(["active", 0]);
    // The limiter cannot be asked: nothing is deleted then either.
    vi.mocked(RateLimiter.prototype.check).mockRejectedValueOnce(new HttpError(503, "internal"));
    expect((await remove(who)).statusCode).toBe(503);
    expect([await status(who), (await rows(who)).length]).toEqual(["active", 0]);
    expect((await remove(who)).statusCode).toBe(200);
    limited();
    expect((await remove(who)).statusCode).toBe(200);
    expect(RateLimiter.prototype.check).toHaveBeenLastCalledWith("accountDeletion", who.accountId);
  });

  it("looks an unknown key up beside the foreground pool, which it cannot fill", async () => {
    const foreground = createAppPool(suite.config.DATABASE_URL, 1);
    const own = buildApp({ config: suite.config, redisPrefix: suite.redisPrefix, media: idleMedia,
      pools: { foreground, maintenance: suite.pool, delivery: suite.pool, preAuth: suite.pool } });
    const held = await foreground.connect();
    try {
      await own.ready();
      const reply = await own.inject({ method: "DELETE", url: "/v1/account",
        headers: { authorization: `Bearer yr1_${"x".repeat(43)}` } });
      expect(reply.statusCode).toBe(401);
    } finally {
      held.release();
      await own.close();
      await foreground.end();
    }
  });

  // Both wait for the account's key, the first one first: PostgreSQL then grants it in that order.
  async function inOrder<A, B>(id: string, first: () => PromiseLike<A>, second: () => PromiseLike<B>): Promise<[A, B]> {
    const holder = await suite.pool.connect();
    const waiting = async () => (await sql(`SELECT count(*)::int AS n FROM pg_locks l JOIN accounts a ON a.lock_seq = l.objid::int
      WHERE a.id = $1 AND l.locktype = 'advisory' AND l.classid = 0 AND NOT l.granted`, [id]))[0].n;
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [id]);
      const one = Promise.resolve(first());
      await expect.poll(waiting, { interval: 10 }).toBe(1);
      const other = Promise.resolve(second());
      await expect.poll(waiting, { interval: 10 }).toBe(2);
      await holder.query("ROLLBACK");
      return await Promise.all([one, other]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
  }

  it("gives two at the same moment one act and the same answer, also when the second is over the limit", async () => {
    for (const second of ["counted", "limited"]) {
      const who = await people.person();
      if (second === "limited") {
        vi.mocked(RateLimiter.prototype.check).mockResolvedValueOnce().mockRejectedValueOnce(new HttpError(429, "rate_limited"));
      }
      const [one, other] = await inOrder(who.accountId, () => remove(who), () => remove(who));
      expect([one.statusCode, other.statusCode, other.body]).toEqual([200, 200, one.body]);
      expect((await rows(who)).length).toBe(1);
    }
  });

  it.each(["deletion first", "other first"])("leaves nothing open beside another act: %s", async (order) => {
    const beside = async (who: Person, rival: () => PromiseLike<unknown>, deleted = 1) => {
      const answer = order === "deletion first" ? (await inOrder(who.accountId, () => remove(who), rival))[0]
        : (await inOrder(who.accountId, rival, () => remove(who)))[1];
      expect([answer.statusCode, (await rows(who)).length, await signIns(who)]).toEqual([deleted ? 200 : 401, deleted, 0]);
      expect((await sql(`SELECT 1 FROM friend_requests WHERE status = 'pending' AND $1 IN (sender, recipient)
        UNION ALL SELECT 1 FROM calls WHERE state IN ('ringing', 'accepted') AND $1 IN (caller, callee)`, [who.accountId])))
        .toEqual([]);
    };
    const [asked, asker] = await two();
    await beside(asked, () => people.send("POST", "/v1/friend-requests", asker, { to: asked.accountId, introPromptId: "new_here" }));
    const [blocked, blocker] = await two();
    await beside(blocked, () => people.block(blocker, blocked));
    const [rung, ringer] = await two();
    const friendshipId = await people.enabled(ringer, rung);
    await beside(rung, () => people.send("POST", "/v1/calls", ringer, { friendshipId }));
    const ring = await people.friendCall("ringing");
    // The ring's own event and push take the keys too, after its answer.
    await new Promise((resolve) => setTimeout(resolve, 500));
    await beside(ring.caller, () => people.action(ring.callee, ring.id, "accept"));
    const judged = await people.person();
    await beside(judged, () => suspend(staff(), "s1", judged.accountId, RULES));
    // Suspended first: kept, not closed. Deleted first: nothing left to suspend.
    expect(await status(judged)).toBe(order === "deletion first" ? "closed" : "suspended");
    const again = await people.person();
    const register = await people.closing(again);
    // A registration that comes first replaces the account, so the deletion's sign-in is over.
    await beside(again, () => againOn503(register), order === "deletion first" ? 1 : 0);
  });

  it("waits for a held call row, and with nothing done when the time is over", async () => {
    const { caller, id } = await people.friendCall("accepted");
    const holder = await suite.pool.connect();
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [id]);
      const began = Date.now();
      expect((await remove(caller)).statusCode).toBe(503);
      expect(Date.now() - began).toBeLessThan(7_000);
      expect([await status(caller), await signIns(caller), (await rows(caller)).length]).toEqual(["active", 1, 0]);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    // Held for a moment only, as the loop that ends calls holds it: the deletion waits and ends the call itself.
    const held = await people.whileHeld((db) => db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [id]), () => remove(caller));
    expect(held.statusCode).toBe(200);
    expect((await sql("SELECT state FROM calls WHERE id = $1", [id]))[0].state).toBe("ended");
  });
});
