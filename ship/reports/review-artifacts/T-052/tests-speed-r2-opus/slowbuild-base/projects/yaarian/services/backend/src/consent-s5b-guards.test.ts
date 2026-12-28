// T-029 S5b regression guards (design section 4, "Regression guards ... H-122, H-123 (legacy)"): they pass on main and must stay green
// when the legacy consent routes lose their account locks.
//  - H-123 (legacy): both friends OFF; both legacy ON PUTs parked at the pair key and released together: both commit, and exactly one
//    mutual rise is pushed (the second ON sees the first), never none (both reading the other as OFF) and never two.
//  - H-122 (legacy): five messages each before 24 h; both ON; POST call: the ring and the VoIP push are delivered, and for each
//    account the warm-up event precedes the mutual one.
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { Delivery } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (condition: () => boolean | Promise<boolean>, ms = 6_000) => {
  for (const start = Date.now(); !await condition(); await new Promise<void>((resolve) => setTimeout(resolve, 20))) {
    if (Date.now() - start > ms) throw new Error("timed out");
  }
};
const settle = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
// The backends waiting on an advisory key that backend $1 holds, and on no other key (F-T-029-2462).
const WAITERS_BEHIND = `SELECT count(*)::int AS n FROM pg_locks w JOIN pg_locks h USING (locktype, database, classid, objid, objsubid)
  WHERE h.locktype = 'advisory' AND h.granted AND NOT w.granted AND h.pid = $1`;

describe.skipIf(skipDbTests)("T-029 S5b legacy guards H-122 and H-123 (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let counter = 0;
  const pushes: Array<{ account: string; kind: string }> = [];
  const voips: string[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, push: {
      standard: async (account, payload) => { pushes.push({ account, kind: payload.kind }); },
      voip: async (account) => { voips.push(account); },
    } });
  }, 15_000);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: "GET" | "PUT" | "POST", url: string, who: RegisterResponse, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${who.sessionToken}` }, ...(payload && { payload }) });
  async function user() {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `guard_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }
  async function friends(warmed: boolean) {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const request = await send("POST", "/v1/friend-requests", a!, { to: b!.accountId, introPromptId: "new_here" });
    const { id: requestId } = request.json<{ id: string }>();
    await send("POST", `/v1/friend-requests/${requestId}/actions`, b!, { requestId, action: "accept" });
    const { rows } = await suite.pool.query<{ id: string }>("SELECT id FROM friendships WHERE account_a = $1 AND account_b = $2", [a!.accountId, b!.accountId]);
    if (warmed) await suite.pool.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [rows[0]!.id]);
    return { id: rows[0]!.id, a: a!, b: b! };
  }
  const mutualPushes = (account: string) => pushes.filter((push) => push.account === account && push.kind === "consent.mutual").length;
  const on = (id: string, who: RegisterResponse) => send("PUT", `/v1/friendships/${id}/call-consent`, who, { friendshipId: id, enabled: true });

  // Two sessions of this database waiting on a per-suite advisory key (derived from a leased account lock_seq, so concurrent suites
  // never collide: F-T-029-2542), for as long as the returned stop() is not called.
  async function unrelatedWaiters(key: string) {
    const pool = new Pool({ connectionString: suite.config.DATABASE_URL, max: 3 });
    let gate: PoolClient | undefined;
    let waiters: PoolClient[] = [];
    let waiting: Array<Promise<unknown>> = [];
    const stop = async () => {
      if (gate) await gate.query("ROLLBACK").catch(() => undefined);
      await Promise.allSettled(waiting);
      for (const client of [gate, ...waiters]) client?.release();
      await pool.end();
    };
    try {
      [gate, ...waiters] = await Promise.all([pool.connect(), pool.connect(), pool.connect()]);
      const lock = "SELECT pg_advisory_xact_lock($1::bigint)";
      await gate!.query("BEGIN");
      await gate!.query(lock, [key]);
      const { pid } = (await gate!.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      waiting = waiters.map((waiter) => waiter.query(lock, [key]));
      await until(async () => (await suite.pool.query<{ n: number }>(WAITERS_BEHIND, [pid])).rows[0]!.n === 2);
      return stop;
    } catch (error) {
      await stop();
      throw error;
    }
  }

  it("H-123 (legacy): both OFF, both ON PUTs parked at the pair key and released together: both commit, exactly one mutual rise", async () => {
    const f = await friends(true);
    const dummyKey = (await suite.pool.query<{ k: string }>("SELECT lock_seq::text AS k FROM accounts WHERE id = $1", [f.a.accountId])).rows[0]!.k;
    const stop = await unrelatedWaiters(dummyKey);
    const holder = await suite.pool.connect();
    const requests: Array<ReturnType<typeof on>> = [];
    try {
      await holder.query("BEGIN");
      await holder.query("SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)", [[f.a.accountId, f.b.accountId]]);
      const { pid } = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      const waiting = async () => (await suite.pool.query<{ n: number }>(WAITERS_BEHIND, [pid])).rows[0]!.n;
      expect(await waiting(), "unrelated advisory waiters do not count").toBe(0);
      requests.push(on(f.id, f.a), on(f.id, f.b));
      await until(async () => await waiting() === 2);
      await holder.query("ROLLBACK");
      const replies = await Promise.all(requests);
      expect(replies.map((reply) => reply.statusCode)).toEqual([200, 200]);
    } finally {
      await holder.query("ROLLBACK");
      await Promise.allSettled(requests);
      holder.release();
      await stop();
    }
    const { rows } = await suite.pool.query<{ n: number }>("SELECT count(*)::int AS n FROM consents WHERE friendship_id = $1", [f.id]);
    expect(rows[0]!.n).toBe(2);
    await until(() => mutualPushes(f.a.accountId) + mutualPushes(f.b.accountId) >= 1);
    await settle(400);
    expect(mutualPushes(f.a.accountId) + mutualPushes(f.b.accountId)).toBe(1);
  });

  it("H-122 (legacy): five messages each before 24 h, both ON, then a call: ring and VoIP delivered, the warm-up event precedes the mutual one", async () => {
    const f = await friends(false);
    const events: Array<{ account: string; mine: boolean; warmedUp: boolean; mutual: boolean }> = [];
    const original = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, ...args) {
      if (body.type === "consent.updated" && body.state.friendshipId === f.id) {
        for (const account of accounts) {
          events.push({ account, mine: body.state.mine, warmedUp: body.state.warmedUp, mutual: body.state.mutual });
        }
      }
      return original.call(this, accounts, body, ...args);
    });
    for (let n = 0; n < 5; n++) {
      for (const sender of [f.a, f.b]) {
        const reply = await send("POST", `/v1/friendships/${f.id}/messages`, sender, { friendshipId: f.id, text: `m${n}` });
        expect(reply.statusCode).toBe(201);
      }
    }
    await until(async () => (await suite.pool.query<{ w: boolean }>("SELECT warmed_up_at IS NOT NULL AS w FROM friendships WHERE id = $1", [f.id])).rows[0]!.w);
    expect((await on(f.id, f.a)).statusCode).toBe(200);
    expect((await on(f.id, f.b)).statusCode).toBe(200);
    const created = await send("POST", "/v1/calls", f.a, { friendshipId: f.id });
    expect(created.statusCode).toBe(201);
    await until(() => voips.includes(f.b.accountId));
    for (const account of [f.a.accountId, f.b.accountId]) {
      const mine = events.filter((event) => event.account === account);
      // The warm-up event comes before the account's own ON, so it has mine=false; the echo of that ON is warmed up too and must not
      // stand in for it (F-T-029-2463).
      expect(mine.filter((event) => event.warmedUp && !event.mine), `${account} got one warm-up event`).toHaveLength(1);
      const warm = mine.findIndex((event) => event.warmedUp && !event.mine);
      const mutual = mine.findIndex((event) => event.mutual);
      expect(warm, `${account} got a warm-up event`).toBeGreaterThanOrEqual(0);
      if (mutual >= 0) expect(warm).toBeLessThan(mutual);
    }
    expect(events.some((event) => event.mutual)).toBe(true);
  });
});
