import { createHash, randomUUID } from "node:crypto";

import type { RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import * as sessionLookup from "./auth/session-lookup.js";
import { RateLimiter } from "./limits.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const TERMS = "2026-12-16";

describe.skipIf(skipDbTests)("read rate limits (T-034 S2; requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let redis: Redis;
  let redisPrefix: string;
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    redisPrefix = `${db.redisPrefix}:read-limits`;
    redis = new Redis(db.config.REDIS_URL);
    app = buildApp({ ...db, redisPrefix });
  }, 15_000);

  afterAll(async () => {
    await app?.close();
    await redis?.quit();
    await db?.close();
  }, 15_000);

  function limitKey(operation: "discovery" | "profileReads", accountId: string): string {
    const digest = createHash("sha256").update(accountId).digest("hex");
    return `${redisPrefix}:limit:${operation}:${digest}`;
  }

  function send(method: HTTPMethods, url: string, user?: RegisterResponse, payload?: object) {
    return app.inject({
      method,
      url,
      ...(payload ? { payload } : {}),
      ...(user ? { headers: { authorization: `Bearer ${user.sessionToken}` } } : {}),
    });
  }

  async function registerUser(prefix: string): Promise<RegisterResponse> {
    counter += 1;
    const res = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(),
      handle: `${prefix}_${counter}`,
      clientVersion: "1.0.0",
      acceptedTermsVersion: TERMS,
      declaredAdult: true,
    });
    expect(res.statusCode).toBe(201);
    const user = res.json() as RegisterResponse;
    const profileRes = await send("PUT", "/v1/me/profile", user, {
      interests: ["cricket"],
      languages: ["en"],
    });
    expect(profileRes.statusCode).toBe(200);
    return user;
  }

  it("limits discovery to 30 requests per minute per account", async () => {
    const a = await registerUser("disc_a");
    const b = await registerUser("disc_b");

    for (let i = 0; i < 30; i += 1) {
      const res = await send("GET", "/v1/discovery?languages=en", a);
      expect(res.statusCode).toBe(200);
    }

    const limited = await send("GET", "/v1/discovery?languages=en", a);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: "rate_limited" });

    const otherAccount = await send("GET", "/v1/discovery?languages=en", b);
    expect(otherAccount.statusCode).toBe(200);
  });

  it("limits profile reads to 120 requests per minute per account", async () => {
    const a = await registerUser("prof_a");
    const b = await registerUser("prof_b");
    const target = await registerUser("prof_t");

    for (let i = 0; i < 120; i += 1) {
      const res = await send("GET", `/v1/profiles/${target.accountId}`, a);
      expect(res.statusCode).toBe(200);
    }

    const limited = await send("GET", `/v1/profiles/${target.accountId}`, a);
    expect(limited.statusCode).toBe(429);
    expect(limited.json()).toEqual({ error: "rate_limited" });

    const otherAccount = await send("GET", `/v1/profiles/${target.accountId}`, b);
    expect(otherAccount.statusCode).toBe(200);
  });

  it("returns 503 for discovery and profile reads when Redis is unavailable", async () => {
    const viewer = await registerUser("down_v");
    const target = await registerUser("down_t");
    const evalSpy = vi.spyOn(Redis.prototype, "eval").mockRejectedValue(new Error("redis unavailable"));
    try {
      const discoveryRes = await send("GET", "/v1/discovery?languages=en", viewer);
      expect(discoveryRes.statusCode).toBe(503);
      expect(discoveryRes.json()).toEqual({ error: "internal" });

      const profileRes = await send("GET", `/v1/profiles/${target.accountId}`, viewer);
      expect(profileRes.statusCode).toBe(503);
      expect(profileRes.json()).toEqual({ error: "internal" });
    } finally {
      evalSpy.mockRestore();
    }
  });

  it("checks the session before rate limiting", async () => {
    const target = await registerUser("auth_t");
    const checkSpy = vi.spyOn(RateLimiter.prototype, "check");
    try {
      expect((await send("GET", "/v1/discovery?languages=en")).statusCode).toBe(401);
      expect((await send("GET", `/v1/profiles/${target.accountId}`)).statusCode).toBe(401);
      expect(checkSpy).not.toHaveBeenCalled();
    } finally {
      checkSpy.mockRestore();
    }
  });

  it("counts discovery and profile reads separately", async () => {
    const viewer = await registerUser("sep_v");
    const target = await registerUser("sep_t");

    for (let i = 0; i < 31; i += 1) {
      expect((await send("GET", `/v1/profiles/${target.accountId}`, viewer)).statusCode).toBe(200);
    }
    for (let i = 0; i < 30; i += 1) {
      expect((await send("GET", "/v1/discovery?languages=en", viewer)).statusCode).toBe(200);
    }
    expect((await send("GET", "/v1/discovery?languages=en", viewer)).statusCode).toBe(429);
    expect((await send("GET", `/v1/profiles/${target.accountId}`, viewer)).statusCode).toBe(200);
  });

  it("sets a 60-second expiry on limit keys and does not extend it on refused requests", async () => {
    const viewer = await registerUser("ttl_v");
    const target = await registerUser("ttl_t");
    const discoveryKey = limitKey("discovery", viewer.accountId);
    const profileKey = limitKey("profileReads", viewer.accountId);

    expect((await send("GET", "/v1/discovery?languages=en", viewer)).statusCode).toBe(200);
    const discoveryTtl = await redis.ttl(discoveryKey);
    expect(discoveryTtl).toBeGreaterThan(0);
    expect(discoveryTtl).toBeLessThanOrEqual(60);
    expect(await redis.expire(discoveryKey, 30)).toBe(1);
    for (let i = 1; i < 30; i += 1) {
      expect((await send("GET", "/v1/discovery?languages=en", viewer)).statusCode).toBe(200);
    }
    expect((await send("GET", "/v1/discovery?languages=en", viewer)).statusCode).toBe(429);
    const discoveryTtlAfter = await redis.ttl(discoveryKey);
    expect(discoveryTtlAfter).toBeGreaterThan(0);
    expect(discoveryTtlAfter).toBeLessThanOrEqual(30);

    expect((await send("GET", `/v1/profiles/${target.accountId}`, viewer)).statusCode).toBe(200);
    const profileTtl = await redis.ttl(profileKey);
    expect(profileTtl).toBeGreaterThan(0);
    expect(profileTtl).toBeLessThanOrEqual(60);
    expect(await redis.expire(profileKey, 30)).toBe(1);
    for (let i = 1; i < 120; i += 1) {
      expect((await send("GET", `/v1/profiles/${target.accountId}`, viewer)).statusCode).toBe(200);
    }
    expect((await send("GET", `/v1/profiles/${target.accountId}`, viewer)).statusCode).toBe(429);
    const profileTtlAfter = await redis.ttl(profileKey);
    expect(profileTtlAfter).toBeGreaterThan(0);
    expect(profileTtlAfter).toBeLessThanOrEqual(30);
  });

  it("rejects rate-limited reads before issuing any database query after the session check", async () => {
    const viewer = await registerUser("pre_v");
    const target = await registerUser("pre_t");
    const querySpy = vi.spyOn(db.pool, "query");
    const originalLookup = sessionLookup.lookupSession;
    const lookupSpy = vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
      const session = await originalLookup(...args);
      querySpy.mockClear();
      return session;
    });
    const evalSpy = vi.spyOn(Redis.prototype, "eval").mockResolvedValue(999);
    try {
      const discoveryRes = await send("GET", "/v1/discovery?languages=en", viewer);
      expect(discoveryRes.statusCode).toBe(429);
      expect(querySpy).not.toHaveBeenCalled();

      const profileRes = await send("GET", `/v1/profiles/${target.accountId}`, viewer);
      expect(profileRes.statusCode).toBe(429);
      expect(querySpy).not.toHaveBeenCalled();
    } finally {
      evalSpy.mockRestore();
      lookupSpy.mockRestore();
      querySpy.mockRestore();
    }
  });
});
