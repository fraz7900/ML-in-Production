// Reviewer probes (Opus, T-048 S3a round 1). Goes into src/auth/ of a copy. Real connections, own schema.
import { createHash, randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { Redis } from "ioredis";

import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { isolatedDatabase } from "../test-db.js";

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

  it("A6 a mixed load on six phones: no 500, no deadlock, one living account for each phone", async () => {
    const s = new PairLockScenario(db);
    try {
      const phones = Array.from({ length: 6 }, () => randomUUID());
      const users: User[] = [];
      for (const phone of phones) users.push(await made(s, phone));
      const role = s.role("setup");
      const seen = new Map<string, number>();
      const note = (what: string, code: number) => seen.set(`${what} ${code}`, (seen.get(`${what} ${code}`) ?? 0) + 1);
      const deadlocks = async () => Number((await db.pool.query("SELECT deadlocks FROM pg_stat_database WHERE datname = current_database()")).rows[0].deadlocks);
      const before = await deadlocks();
      const end = Date.now() + 9_000;
      const pick = (n: number) => Math.floor(Math.random() * n);
      const limits = setInterval(() => { void redis.keys(`${db.redisPrefix}:limit:*`).then((keys) => keys.length ? redis.del(...keys) : 0); }, 100);
      const worker = async () => {
        while (Date.now() < end) {
          const [a, b] = [pick(6), pick(6)];
          const me = users[a]!;
          const kind = pick(6);
          if (kind === 0) {
            const first = await register(s, role, phones[a]!);
            note("register", first.statusCode);
            const value = first.headers[HEADER];
            const done = first.statusCode === 201 ? first : typeof value === "string" ? await register(s, role, phones[a]!, value) : undefined;
            if (done && done !== first) note("confirm", done.statusCode);
            if (done?.statusCode === 201) users[a] = RegisterResponse.parse(done.json());
          } else if (kind === 1 && a !== b) {
            const sent = await s.send(role, "POST", "/v1/friend-requests", me, { to: users[b]!.accountId, introPromptId: "new_here" });
            note("request", sent.statusCode);
            if (sent.statusCode === 201) {
              const id = sent.json().id as string;
              note("accept", (await s.send(role, "POST", `/v1/friend-requests/${id}/actions`, users[b]!, { requestId: id, action: "accept" })).statusCode);
            }
          } else if (kind === 2) note("profile", (await use(s, me)).statusCode);
          else if (kind === 3 && a !== b && pick(6) === 0) note("block", (await s.send(role, "POST", "/v1/blocks", me, { accountId: users[b]!.accountId })).statusCode);
          else if (kind === 4) note("renew", (await s.send(role, "POST", "/v1/session/renew", me)).statusCode);
          else {
            const list = await s.send(role, "GET", "/v1/friendships", me);
            const id = list.statusCode === 200 ? list.json().items[0]?.id as string | undefined : undefined;
            if (id) note("chat", (await s.chat(id, me)).statusCode);
          }
        }
      };
      await Promise.all(Array.from({ length: 7 }, worker));
      clearInterval(limits);
      console.log("LOAD", JSON.stringify(Object.fromEntries([...seen].sort())), "deadlocks (database-wide)", await deadlocks() - before);
      expect([...seen.keys()].filter((key) => / 5\d\d$/.test(key))).toEqual([]);
      const { rows } = await db.pool.query(`SELECT count(*)::int AS n FROM accounts WHERE install_hash = ANY($1) AND status = 'active'`, [phones.map(hash)]);
      expect(rows[0].n).toBe(6);
      const bad = await db.pool.query("SELECT count(*)::int AS n FROM sessions s JOIN accounts a ON a.id = s.account_id WHERE a.status = 'closed'");
      expect(bad.rows[0].n).toBe(0);
    } finally { await s.finish(); }
  }, 30_000);
});
