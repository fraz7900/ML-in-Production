// Reviewer probe, T-048 S4: one phone replaces a never-used account again and again (allowed without a question or a limit).
// Its living account then opens discovery. What that costs it, and an uninvolved person at the same moment. Real routes only.
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase } from "./test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let redis: Redis;
beforeAll(async () => {
  db = await isolatedDatabase();
  const { pool: _unused, ...rest } = db;
  void _unused;
  app = buildApp({ ...rest, pool: db.pool });
  await app.ready();
  redis = new Redis(db.config.REDIS_URL);
});
afterAll(async () => { await app?.close(); await redis?.quit(); await db?.close(); });
const forgetLimits = async () => { const keys = await redis.keys(`${db.redisPrefix}:limit:*`); if (keys.length) await redis.del(...keys); };

const PEOPLE = Number(process.env.PROBE_PEOPLE ?? 20_000);
const CLOSED = Number(process.env.PROBE_CLOSED ?? 60);

it("measures through the routes", async () => {
  await db.pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, status, interests, languages, profile_set)
    SELECT 'acct_' || md5(n::text), 'p_' || translate(n::text, '0123456789', 'abcdefghij'), '2026-12-16', true, 'active', '{music}', '{en}', true FROM generate_series(1, $1::int) n`, [PEOPLE]);
  await db.pool.query(`INSERT INTO blocks SELECT 'acct_' || md5(n::text), 'acct_' || md5((n + 7)::text) FROM generate_series(1, $1::int) n`, [PEOPLE - 10]);
  const phone = randomUUID();
  let n = 0;
  const letters = (k: number) => String(k).replace(/\d/g, (d) => String.fromCharCode(97 + Number(d)));
  const register = async (install: string) => {
    const r = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: install, handle: `dos_${letters(1000 + ++n)}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    expect(r.statusCode, r.body).toBe(201);
    return RegisterResponse.parse(r.json());
  };
  let me = await register(phone);
  // Rate limit: 5 registrations a minute for each phone. It is reset here, so this is what 12 minutes give.
  for (let i = 0; i < CLOSED; i++) { await forgetLimits(); me = await register(phone); }
  await forgetLimits();
  const other = await register(randomUUID());
  await db.pool.query("ANALYZE accounts");
  await db.pool.query("ANALYZE blocks");
  const discover = async (u: RegisterResponse) => {
    const t = performance.now();
    const r = await app.inject({ method: "GET", url: "/v1/discovery?languages=en&interests=music&limit=50", headers: { authorization: `Bearer ${u.sessionToken}` } });
    return `${r.statusCode} after ${Math.round(performance.now() - t)} ms`;
  };
  const settings = async (u: RegisterResponse) => {
    const t = performance.now();
    const r = await app.inject({ method: "GET", url: "/v1/friend-requests", headers: { authorization: `Bearer ${u.sessionToken}` } });
    return `${r.statusCode} after ${Math.round(performance.now() - t)} ms`;
  };
  console.log(`${PEOPLE} people, ${CLOSED} closed accounts, no block on any of them, pool ${db.pool.options.max}`);
  console.log("uninvolved, alone: discovery", await discover(other), "| requests", await settings(other));
  console.log("the phone, alone: discovery", await discover(me));
  const busy = Array.from({ length: db.pool.options.max }, () => discover(me));
  await new Promise((r) => setTimeout(r, 300));
  console.log("uninvolved, beside", busy.length, "of the phone's: requests", await settings(other));
  console.log("the phone's:", (await Promise.all(busy)).join(", "));
}, 120_000);
