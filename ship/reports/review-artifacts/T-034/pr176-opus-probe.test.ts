// PR #176 review probe (not for merge as is): prints observed behaviour of the two new limits.
import { randomUUID } from "node:crypto";

import { newOpaqueId, type RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase } from "./test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let me: RegisterResponse;
const get = (url: string) => app.inject({ method: "GET", url, headers: { authorization: `Bearer ${me.sessionToken}` } });

beforeAll(async () => {
  db = await isolatedDatabase();
  app = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:probe` });
  const res = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
    installId: randomUUID(), handle: "probe_me", clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
  me = res.json();
}, 15_000);
afterAll(async () => { await app?.close(); await db?.close(); }, 15_000);

it("a refused read issues no pool.query at all, so the test can assert that instead of matching SQL text", async () => {
  const query = vi.spyOn(db.pool, "query");
  const limiter = vi.spyOn(Redis.prototype, "eval").mockResolvedValue(999);
  const statuses = [(await get("/v1/discovery?languages=en")).statusCode, (await get(`/v1/profiles/${me.accountId}`)).statusCode];
  const calls = query.mock.calls.map(([sql]) => String(sql).trim().slice(0, 60));
  limiter.mockRestore();
  query.mockRestore();
  console.log("refused", statuses, "pool.query calls", calls);
  expect(calls).toEqual([]);
});

it("invalid and unknown profile reads count toward the limit, and refusals do not extend the window", async () => {
  const seen: Record<string, number> = {};
  for (let i = 0; i < 122; i += 1) {
    const { statusCode } = await get(i % 2 ? "/v1/profiles/not-an-id" : `/v1/profiles/${newOpaqueId("acct")}`);
    seen[statusCode] = (seen[statusCode] ?? 0) + 1;
  }
  const redis = new Redis(db.config.REDIS_URL);
  const keys = await redis.keys(`${db.redisPrefix}:probe:limit:profileReads:*`);
  const before = await redis.pttl(keys[0]!);
  await get("/v1/profiles/not-an-id");
  const after = await redis.pttl(keys[0]!);
  await redis.quit();
  console.log("statuses", seen, "keys", keys.length, "ttl", before, after);
  expect(after).toBeLessThanOrEqual(before);
});

it("the app's comma-joined filters", async () => {
  console.log("comma", (await get("/v1/discovery?languages=en%2Cur&limit=20")).statusCode, "repeated", (await get("/v1/discovery?languages=en&languages=ur&limit=20")).statusCode);
});
