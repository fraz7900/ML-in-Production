import { randomUUID } from "node:crypto";

import { CLOSE_ACCOUNT_HEADER, EXISTING_ACCOUNT_HEADER, ExistingAccountValue, RegisterResponse } from "@yaarian/shared";
import { Redis } from "ioredis";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { buildApp } from "../app.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";

describe.skipIf(skipDbTests)("T-048 S3a: a phone may close its old account and make a new one", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  let handles = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db });
    redis = new Redis(db.config.REDIS_URL);
  });
  // The tests register more often than real phones may in a minute: each starts with fresh counters.
  const forgetLimits = async () => {
    const keys = await redis.keys(`${db.redisPrefix}:limit:*`);
    if (keys.length > 0) await redis.del(...keys);
  };
  beforeEach(forgetLimits);
  afterAll(async () => {
    await app?.close();
    await redis?.quit();
    await db?.close();
  });

  const handle = () => `rp_${String.fromCharCode(...[...String(++handles)].map((digit) => 97 + Number(digit)))}`;
  const register = (installId: string, name: string, close?: string) => app.inject({ method: "POST",
    url: "/v1/accounts", headers: close === undefined ? {} : { [CLOSE_ACCOUNT_HEADER]: close },
    payload: { installId, handle: name, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16",
      declaredAdult: true } });
  const created = async (installId: string, name = handle(), close?: string) => {
    const response = await register(installId, name, close);
    expect(response.statusCode, response.body).toBe(201);
    return RegisterResponse.parse(response.json());
  };
  const call = (user: RegisterResponse, method: "GET" | "PUT", url: string, payload?: object) => app.inject({
    method, url, headers: { authorization: `Bearer ${user.sessionToken}` }, ...(payload ? { payload } : {}) });
  // A saved profile is the plainest use of an account.
  const use = async (user: RegisterResponse) => {
    const saved = await call(user, "PUT", "/v1/me/profile", { interests: ["music"], languages: ["en"] });
    expect(saved.statusCode, saved.body).toBe(200);
  };
  // What a registration could write: every account and every sign-in of the suite.
  const written = async () => (await db.pool.query(`SELECT
    (SELECT json_agg(a ORDER BY a.id) FROM accounts a) AS accounts,
    (SELECT json_agg(s ORDER BY s.token_hash) FROM sessions s) AS sessions`)).rows[0];
  // The refusal that asks: returns the value that would confirm it.
  const asked = async (installId: string, close?: string) => {
    const before = await written();
    const response = await register(installId, handle(), close);
    expect([response.statusCode, response.json()]).toEqual([409, { error: "conflict" }]);
    expect(await written()).toEqual(before);
    return ExistingAccountValue.parse(response.headers[EXISTING_ACCOUNT_HEADER.toLowerCase()]);
  };

  it("answers a late earlier registration with 409 once the new account is used, and keeps its sign-in", async () => {
    const phone = randomUUID();
    const first = await created(phone);
    await use(first);
    const confirmed = await asked(phone);
    const second = await created(phone, handle(), confirmed);
    await use(second);

    // The first request of this phone, and the one that closed the first account, arrive once more.
    const forSecond = await asked(phone);
    expect(await asked(phone, confirmed)).toBe(forSecond);
    expect(forSecond).not.toBe(confirmed);
    expect((await call(second, "GET", "/v1/me/profile")).statusCode).toBe(200);
  });
});
