// REVIEW T-041 S5c3a: which pool the "missed call" check uses, a suspended callee, a closing between the expiry and the
// push, and a sign-in that ends on the other ways through the token route.
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, createAppPool } from "../../projects/yaarian/services/backend/src/app.js";
import { expireRingingCalls } from "../../projects/yaarian/services/backend/src/calls/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import type { Services } from "../../projects/yaarian/services/backend/src/services.js";
import { callPeople } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const settle = (ms = 300) => new Promise((resolve) => setTimeout(resolve, ms));

describe("review S5c3a: the push check and the token", () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  const limit = vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  beforeAll(async () => { suite = await isolatedDatabase(); });
  afterAll(async () => { limit.mockRestore(); await suite?.close(); });

  it("four pools, as in production: the pool the check asks, and what happens while the requests' pool is used up", async () => {
    const url = suite.config.DATABASE_URL;
    const pools = { foreground: createAppPool(url, 2), maintenance: createAppPool(url, 3), delivery: createAppPool(url, 2), preAuth: createAppPool(url, 2) };
    const asked: string[] = [];
    for (const [name, pool] of Object.entries(pools)) {
      const query = pool.query.bind(pool) as (...args: unknown[]) => unknown;
      (pool as unknown as { query: unknown }).query = (...args: unknown[]) => {
        const text = String((args[0] as { text?: string })?.text ?? args[0]);
        if (text.includes("status <> 'closed'")) asked.push(`missed:${name}`);
        if (text.includes("FROM friendships f\n    JOIN accounts a ON a.id = $2")) asked.push(`friendship:${name}`);
        return query(...args);
      };
    }
    const pushes: Array<{ account: string; kind: string }> = [];
    const push = async (account: string, payload: { kind: string }) => { pushes.push({ account, kind: payload.kind }); };
    const lines: string[] = [];
    // The app with its own sweep: maintenanceServices as buildApp makes them.
    const app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pools, redisPrefix: suite.redisPrefix,
      media: idleMedia, push: { standard: push, voip: push as never }, maintenance: true, log: (line) => lines.push(line) });
    try {
      await app.ready();
      const people = callPeople(app, suite.pool);
      const kinds = (id: string) => pushes.filter((sent) => sent.account === id).map((sent) => sent.kind);
      const first = await people.friendCall("ringing");
      await settle();
      pushes.length = asked.length = 0;
      await people.ringOut(suite.pool, first.id);
      await expect.poll(() => kinds(first.callee.accountId), { timeout: 5_000 }).toEqual(["call.missed"]);
      console.log("REVIEW free pools: asked", [...new Set(asked)]);

      const second = await people.friendCall("ringing");
      await settle();
      const state = async () => (await suite.pool.query<{ state: string }>("SELECT state FROM calls WHERE id = $1", [second.id])).rows[0]!.state;
      pushes.length = asked.length = lines.length = 0;
      const taken = [await pools.foreground.connect(), await pools.foreground.connect()];
      await people.ringOut(suite.pool, second.id);
      await expect.poll(state, { timeout: 5_000 }).toBe("expired");
      await settle(3_500);
      for (const client of taken) client.release();
      await settle(500);
      console.log("REVIEW requests' pool used up: pushes", kinds(second.callee.accountId), "asked", [...new Set(asked)],
        "dropped lines", lines.filter((line) => line.includes("delivery_dropped")).length);
    } finally {
      await app.close();
      await Promise.all(Object.values(pools).map((pool) => pool.end()));
    }
  });

  async function plainApp(media: Services["media"] = idleMedia) {
    const pushes: string[] = [];
    const push = async (account: string, payload: { kind: string }) => { pushes.push(`${account} ${payload.kind}`); };
    const fake = { standard: push, voip: push as never };
    const config = { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 };
    const app = buildApp({ config, pool: suite.pool, redisPrefix: suite.redisPrefix, media, push: fake });
    await app.ready();
    const services = { pool: suite.pool, config, delivery: new Delivery(fake), media, warnRoomCleanup: () => undefined } as unknown as Services;
    return { app, pushes, services, people: callPeople(app, suite.pool) };
  }

  it("a suspended callee still gets the missed call, as before", async () => {
    const { app, pushes, services, people } = await plainApp();
    const call = await people.friendCall("ringing");
    await settle();
    pushes.length = 0;
    await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.callee.accountId]);
    await people.ringOut(suite.pool, call.id);
    await expireRingingCalls(services);
    await settle();
    expect(pushes).toEqual([`${call.callee.accountId} call.missed`]);
    await app.close();
  });

  it("a closing between the expiry and the push: no push", async () => {
    const { app, pushes, services, people } = await plainApp();
    const call = await people.friendCall("ringing");
    await settle();
    pushes.length = 0;
    await people.ringOut(suite.pool, call.id);
    const close = await people.closing(call.callee);
    // The check itself is held until the closing is stored.
    let let_go: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => { let_go = resolve; });
    const sendPool = new Proxy(suite.pool, { get(target, key) {
      if (key !== "query") { const value = Reflect.get(target, key) as unknown; return typeof value === "function" ? value.bind(target) : value; }
      return async (...args: unknown[]) => { await gate; return (target.query as (...all: unknown[]) => Promise<unknown>).apply(target, args); };
    } }) as Pool;
    await expireRingingCalls({ ...services, sendPool });
    expect((await close()).statusCode).toBe(201);
    let_go();
    await settle();
    expect(pushes).toEqual([]);
    await app.close();
  });

  it.each(["a pending create is seen", "the room is absent and made again"])("the sign-in ends while %s: 401, nothing of a token stored", async (way) => {
    let call: Awaited<ReturnType<ReturnType<typeof callPeople>["friendCall"]>> | undefined;
    const signOut = async () => { if (call) await suite.pool.query("DELETE FROM sessions WHERE account_id = $1", [call.callee.accountId]); };
    let made = 0;
    const base = idleMedia as Services["media"];
    const media: Services["media"] = { ...base,
      async probe(id) {
        if (!call) return base.probe(id);
        if (way.startsWith("a pending")) { await signOut(); return { nonce: "room_pending", sid: "RM_new" }; }
        return made ? { nonce: (await suite.pool.query<{ n: string }>("SELECT room_nonce AS n FROM calls WHERE id = $1", [id])).rows[0]!.n, sid: "RM_again" } : null;
      },
      async open(id, nonce) {
        if (!call) return base.open(id, nonce);
        made++;
        await signOut();
        return "RM_again";
      } };
    const { app, people } = await plainApp(media);
    const ready = await people.friendCall("accepted");
    if (way.startsWith("a pending")) {
      await suite.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'room_pending', 'repair', 'ambiguous')", [ready.id]);
    }
    call = ready;
    const reply = await people.send("POST", `/v1/calls/${ready.id}/token`, ready.callee);
    const row = (await suite.pool.query("SELECT state, latest_token_exp_at, (SELECT count(*)::int FROM room_provisioning WHERE call_id = id) AS pending FROM calls WHERE id = $1", [ready.id])).rows[0];
    console.log("REVIEW", way, reply.statusCode, reply.json(), row, "rooms made", made);
    expect(reply.statusCode).toBe(401);
    expect(row).toMatchObject({ state: "accepted", latest_token_exp_at: null });
    await app.close();
  });
});
