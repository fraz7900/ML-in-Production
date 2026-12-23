import { randomUUID } from "node:crypto";

import type { RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { RateLimiter } from "./limits.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const TERMS = "2026-12-16";

describe.skipIf(skipDbTests)("read rate limits (T-034 S2; requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let counter = 0;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:read-limits` });
  }, 15_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  }, 15_000);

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

  it("rejects rate-limited reads before querying other accounts", async () => {
    const viewer = await registerUser("pre_v");
    const target = await registerUser("pre_t");
    const querySpy = vi.spyOn(db.pool, "query");
    const evalSpy = vi.spyOn(Redis.prototype, "eval").mockResolvedValue(999);
    try {
      const discoveryRes = await send("GET", "/v1/discovery?languages=en", viewer);
      expect(discoveryRes.statusCode).toBe(429);
      const profileRes = await send("GET", `/v1/profiles/${target.accountId}`, viewer);
      expect(profileRes.statusCode).toBe(429);

      const sqls = querySpy.mock.calls.map(([sql]) => String(sql));
      expect(sqls.some((sql) => sql.includes("FROM accounts") && sql.includes("declared_adult"))).toBe(false);
    } finally {
      evalSpy.mockRestore();
      querySpy.mockRestore();
    }
  });
});
