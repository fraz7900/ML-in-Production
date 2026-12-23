// Reviewer probe, T-048 S4: migration 030 on old rows, twice at once, beside a running older server; the rollback text;
// and the clock time of X's request with and without the late block.
import { randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { expect, it } from "vitest";

import { buildApp } from "./app.js";
import { migrate } from "./db.js";
import { isolatedDatabase } from "./test-db.js";
// The backend at fa1db22e, before S4.
import { buildApp as buildOld } from "../../../../old/services/backend/src/app.js";

type U = RegisterResponse;
let n = 0;
const handle = () => `mg_${String(1000 + ++n).replace(/\d/g, (d) => String.fromCharCode(97 + Number(d)))}`;

async function setup() {
  const db = await isolatedDatabase();
  const redis = new Redis(db.config.REDIS_URL);
  const forget = async () => { const keys = await redis.keys(`${db.redisPrefix}:limit:*`); if (keys.length) await redis.del(...keys); };
  const on = (app: ReturnType<typeof buildApp>) => {
    const call = (u: U, method: HTTPMethods, url: string, payload?: object) => app.inject({ method, url,
      headers: { authorization: `Bearer ${u.sessionToken}` }, ...(payload ? { payload } : {}) });
    const reg = (phone: string, close?: string) => app.inject({ method: "POST", url: "/v1/accounts", headers: close ? { [CLOSE_ACCOUNT_HEADER]: close } : {},
      payload: { installId: phone, handle: handle(), clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    const person = async (phone: string = randomUUID()) => {
      await forget();
      let r = await reg(phone);
      if (r.statusCode === 409) r = await reg(phone, String(r.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()]));
      expect(r.statusCode, r.body).toBe(201);
      const u = RegisterResponse.parse(r.json());
      await call(u, "PUT", "/v1/me/profile", { interests: ["music"], languages: ["en"] });
      return u;
    };
    const ask = (a: U, b: U) => call(a, "POST", "/v1/friend-requests", { to: b.accountId, introPromptId: "new_here" });
    const list = async (u: U) => ((await call(u, "GET", "/v1/friend-requests")).json().items as Array<{ id: string; status: string }>).map((i) => i.status);
    const act = async (u: U, id: string, action: string) => (await call(u, "POST", `/v1/friend-requests/${id}/actions`, { requestId: id, action })).statusCode;
    return { call, person, ask, list, act };
  };
  return { db, redis, forget, on };
}

it("030: old rows, two servers at once, beside a transaction of the older server, which goes on afterwards", async () => {
  const { db, redis, on } = await setup();
  const old = buildOld({ ...db } as never) as unknown as ReturnType<typeof buildApp>;
  try {
    // Back to the state before 030.
    await db.pool.query("ALTER TABLE friend_requests DROP COLUMN held");
    await db.pool.query("DELETE FROM schema_migrations WHERE filename = '030_held_requests.sql'");
    const o = on(old);
    const [a, b, c] = [await o.person(), await o.person(), await o.person()];
    expect((await o.ask(a, b)).statusCode).toBe(201);
    const open = await db.pool.connect();
    await open.query("BEGIN");
    await open.query("UPDATE friend_requests SET status = status");
    let done = 0;
    const runs = [migrate(db.pool), migrate(db.pool)].map((r) => r.then(() => { done++; }));
    await new Promise((r) => setTimeout(r, 300));
    expect(done).toBe(0);
    const behind = o.ask(b, c); // a request of the older server that comes while the file waits
    await new Promise((r) => setTimeout(r, 100));
    await open.query("COMMIT");
    open.release();
    await Promise.all(runs);
    expect((await behind).statusCode).toBe(201);
    await migrate(db.pool);
    expect((await db.pool.query("SELECT held, count(*)::int AS n FROM friend_requests GROUP BY held")).rows).toEqual([{ held: false, n: 2 }]);
    expect((await db.pool.query("SELECT count(*)::int AS n FROM schema_migrations WHERE filename LIKE '030%'")).rows).toEqual([{ n: 1 }]);
    const r = await o.ask(a, c);
    expect([r.statusCode, await o.list(c)]).toEqual([201, ["pending", "pending"]]);
    expect(await o.act(c, r.json().id, "accept")).toBe(200);
  } finally { await old.close(); await redis.quit(); await db.close(); }
}, 40_000);

it("the rollback text: what the older server shows with and without the statement, and when the newer one still runs", async () => {
  const { db, redis, on } = await setup();
  const app = buildApp({ ...db });
  const old = buildOld({ ...db } as never) as unknown as ReturnType<typeof buildApp>;
  try {
    const [now, before] = [on(app), on(old)];
    const world = async () => { const phone = randomUUID(); const x = await now.person(); const o = await now.person(phone); const s = await now.person(phone);
      expect((await now.call(x, "POST", "/v1/blocks", { accountId: o.accountId })).statusCode).toBe(204); return { x, s }; };
    const one = await world();
    const id = (await now.ask(one.x, one.s)).json().id;
    console.log("without the statement: older server shows S", await before.list(one.s));
    await db.pool.query("UPDATE friend_requests SET status = 'expired' WHERE held AND status = 'pending'");
    console.log("after it:", await before.list(one.s), "accept:", await before.act(one.s, id, "accept"));
    // The newer server is still up between the statement and the change of servers.
    const two = await world();
    const late = (await now.ask(two.x, two.s)).json().id;
    console.log("asked on the newer server after the statement: older server shows S", await before.list(two.s), "accept:", await before.act(two.s, late, "accept"));
  } finally { await app.close(); await old.close(); await redis.quit(); await db.close(); }
}, 40_000);

it("clock time of X's request and cancel, held and ordinary in turn", async () => {
  const { db, redis, forget, on } = await setup();
  const app = buildApp({ ...db, push: { standard: async () => undefined, voip: async () => undefined } });
  try {
    const u = on(app);
    const x = await u.person();
    const make = async (late: boolean) => { const phone = randomUUID(); const o = await u.person(phone); const s = await u.person(phone);
      if (late) await u.call(x, "POST", "/v1/blocks", { accountId: o.accountId }); return s; };
    const [held, plain] = [await make(true), await make(false)];
    const times: Record<string, number[]> = { held: [], plain: [], heldCancel: [], plainCancel: [] };
    for (let i = 0; i < 300; i++) {
      if (i % 4 === 0) await forget();
      for (const [name, s] of i % 2 ? [["held", held], ["plain", plain]] as const : [["plain", plain], ["held", held]] as const) {
        let t = performance.now();
        const r = await u.ask(x, s);
        times[name]!.push(performance.now() - t);
        expect(r.statusCode).toBe(201);
        t = performance.now();
        await u.act(x, r.json().id, "cancel");
        times[`${name}Cancel`]!.push(performance.now() - t);
      }
    }
    for (const [name, all] of Object.entries(times)) {
      const s = all.slice(20).sort((a, b) => a - b);
      const q = (p: number) => s[Math.floor(s.length * p)]!.toFixed(2);
      console.log(`${name}: 25 % ${q(0.25)}, median ${q(0.5)}, 75 % ${q(0.75)} ms`);
    }
  } finally { await app.close(); await redis.quit(); await db.close(); }
}, 60_000);
