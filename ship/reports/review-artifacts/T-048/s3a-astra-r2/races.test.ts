// Reviewer probes (Opus, T-048 S3a round 1). Goes into src/auth/ of a copy. Real connections, own schema.
import { createHash, randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";

import { PairLockScenario, type Role, type User } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const HEADER = EXISTING_ACCOUNT_HEADER.toLowerCase();
let handles = 0;
const handle = () => `pr_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
const body = (installId: string, name = handle()) =>
  ({ installId, handle: name, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
const hash = (value: string) => createHash("sha256").update(value).digest("hex");

describe("reviewer races", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let redis: Redis;
  beforeAll(async () => { db = await isolatedDatabase(); redis = new Redis(db.config.REDIS_URL); });
  beforeEach(async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  });
  afterAll(async () => { await redis?.quit(); await db?.close(); });

  const scenario = async (test: (s: PairLockScenario) => Promise<void>) => {
    const s = new PairLockScenario(db);
    try { await test(s); } finally { await s.finish(); }
  };
  const register = (s: PairLockScenario, role: Role, phone: string, close?: string, name = handle()) =>
    s.send(role, "POST", "/v1/accounts", undefined, body(phone, name), close ? { [CLOSE_ACCOUNT_HEADER]: close } : {});
  const made = async (s: PairLockScenario, phone: string): Promise<User> => {
    const reply = await register(s, s.role("setup"), phone);
    expect(reply.statusCode).toBe(201);
    return RegisterResponse.parse(reply.json());
  };
  const use = (s: PairLockScenario, user: User) => s.send(s.role("setup"), "PUT", "/v1/me/profile", user,
    { interests: ["music"], languages: ["en"] });
  const status = async (id: string) => (await db.pool.query("SELECT status FROM accounts WHERE id = $1", [id])).rows[0].status as string;
  // Parks a replacement after it has the keys and has judged the account: the sign-in row is held as delivery holds it.
  const parkedAfterJudging = async (s: PairLockScenario, account: User, phone: string, close?: string) => {
    const hold = await s.hold(s.role("event"), [["SELECT 1 FROM sessions WHERE account_id = $1 FOR SHARE", [account.accountId]]]);
    const replacement = await s.park(s.role("new"), () => register(s, s.role("new"), phone, close), s.role("event"));
    return { hold, replacement };
  };

  it("A1 staff bans by plain SQL, without the key, after the account was judged: the phone stays refused", () => scenario(async (s) => {
    const phone = randomUUID();
    const account = await made(s, phone);
    const { hold, replacement } = await parkedAfterJudging(s, account, phone);
    await db.pool.query("UPDATE accounts SET status = 'banned' WHERE id = $1", [account.accountId]);
    await hold.release();
    expect([(await replacement.promise).statusCode, await status(account.accountId)]).toEqual([403, "banned"]);
  }));

  it("A2 staff bans while the replacement has the row: the ban fails loudly, never on a closed account in silence", () => scenario(async (s) => {
    const phone = randomUUID();
    const account = await made(s, phone);
    // Stops the replacement after its UPDATE of the account, at the insert of the new one: the handle is in flight elsewhere.
    const name = handle();
    const other = await s.hold(s.role("handle"), [[`INSERT INTO accounts (id, install_hash, handle, terms_version, declared_adult)
      VALUES ($1, $2, $3, '2026-12-16', true)`, [`acct_${randomUUID()}`, hash(randomUUID()), name]]]);
    const replacement = await s.park(s.role("new"), () => register(s, s.role("new"), phone, undefined, name), s.role("handle"));
    const ban = db.pool.query("UPDATE accounts SET status = 'banned' WHERE id = $1", [account.accountId])
      .then(() => "banned", (error: { constraint?: string }) => String(error.constraint));
    await new Promise((resolve) => setTimeout(resolve, 200));
    await other.release();
    expect([(await replacement.promise).statusCode, await ban, await status(account.accountId)])
      .toEqual([201, "accounts_closed_check", "closed"]);
  }));

  it.each(["request", "report", "block"])("A3 a %s that is sent while the replacement holds the keys answers 401 and leaves nothing", (kind) =>
    scenario(async (s) => {
      const phone = randomUUID();
      const [account, other] = [await made(s, phone), await made(s, randomUUID())];
      const { hold, replacement } = await parkedAfterJudging(s, account, phone);
      const act = s.role("act");
      const sent = await s.park(act, () => kind === "request"
        ? s.send(act, "POST", "/v1/friend-requests", account, { to: other.accountId, introPromptId: "new_here" })
        : kind === "report" ? s.send(act, "POST", "/v1/reports", account, { targetAccountId: other.accountId, context: "profile", category: "harassment" })
          : s.send(act, "POST", "/v1/blocks", account, { accountId: other.accountId }), s.role("new"));
      await hold.release();
      expect([(await replacement.promise).statusCode, (await sent.promise).statusCode]).toEqual([201, 401]);
      const left = await db.pool.query(`SELECT (SELECT count(*)::int FROM friend_requests WHERE sender = $1)
        + (SELECT count(*)::int FROM reports WHERE reporter = $1) + (SELECT count(*)::int FROM blocks WHERE blocker = $1) AS n`, [account.accountId]);
      expect(left.rows[0].n).toBe(0);
    }));

  it.each(["request", "report"])("A4 a real %s in flight before the replacement: it is asked about, not closed", (kind) => scenario(async (s) => {
    const phone = randomUUID();
    const [account, other] = [await made(s, phone), await made(s, randomUUID())];
    // The action holds its keys and stands at its own table.
    const table = await s.hold(s.role("table"), [`LOCK TABLE ${kind === "request" ? "friend_requests" : "reports"} IN SHARE ROW EXCLUSIVE MODE`]);
    const act = s.role("act");
    const sent = await s.park(act, () => kind === "request"
      ? s.send(act, "POST", "/v1/friend-requests", account, { to: other.accountId, introPromptId: "new_here" })
      : s.send(act, "POST", "/v1/reports", account, { targetAccountId: other.accountId, context: "profile", category: "harassment" }), s.role("table"));
    const replacement = await s.park(s.role("new"), () => register(s, s.role("new"), phone), act);
    await table.release();
    expect((await sent.promise).statusCode).toBeLessThan(300);
    const reply = await replacement.promise;
    expect([reply.statusCode, typeof reply.headers[HEADER], await status(account.accountId)]).toEqual([409, "string", "active"]);
  }));

  it("A5 the confirmed request twice at once: one living account, nobody else's, and a used one is never the second victim", () => scenario(async (s) => {
    const phone = randomUUID();
    const account = await made(s, phone);
    await use(s, account);
    const value = String((await register(s, s.role("setup"), phone)).headers[HEADER]);
    const { hold, replacement } = await parkedAfterJudging(s, account, phone, value);
    const twin = await s.park(s.role("twin"), () => register(s, s.role("twin"), phone, value), s.role("new"));
    await hold.release();
    const replies = [await replacement.promise, await twin.promise];
    expect(replies.map((reply) => reply.statusCode)).toEqual([201, 201]);
    const living = await db.pool.query("SELECT id FROM accounts WHERE install_hash = $1", [hash(phone)]);
    expect(living.rows).toEqual([{ id: replies[1]!.json().accountId }]);
    // Now the living one is used: the same old value closes nothing.
    await use(s, RegisterResponse.parse(replies[1]!.json()));
    const late = await register(s, s.role("setup"), phone, value);
    expect([late.statusCode, late.headers[HEADER] !== value, await status(replies[1]!.json().accountId)]).toEqual([409, true, "active"]);
  }));

})
