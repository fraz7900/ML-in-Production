// Place in projects/yaarian/services/backend/src/auth/. Run from services/backend with
// ../../node_modules/.bin/vitest run --no-fsModuleCache src/auth/F-T-033-81.test.ts
import { randomUUID } from "node:crypto";

import { type RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "../app.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";

const TERMS = "2026-12-16";

describe.skipIf(skipDbTests)("F-T-033-81 bodyless requests (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let logs: string[];
  let counter = 0;

  beforeAll(async () => {
    logs = [];
    db = await isolatedDatabase();
    app = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:session-routes`, log: (line) => logs.push(line) });
    port = await startServer(app, 0);
  }, 15_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  }, 15_000);

  function send(method: HTTPMethods, url: string, token?: string, payload?: object) {
    return app.inject({
      method,
      url,
      ...(payload ? { payload } : {}),
      ...(token ? { headers: { authorization: `Bearer ${token}` } } : {}),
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
    const profileRes = await send("PUT", "/v1/me/profile", user.sessionToken, {
      interests: ["cricket"],
      languages: ["en"],
    });
    expect(profileRes.statusCode).toBe(200);
    return user;
  }

  it("astra body-POST", async () => {
    const u = await registerUser("extra");
    const r = await send("POST", "/v1/session/renew", u.sessionToken, {extra: true});
    expect(r.statusCode).toBe(400);
  });

  it("astra body-DELETE", async () => {
    const u = await registerUser("extra");
    const r = await send("DELETE", "/v1/session", u.sessionToken, {extra: true});
    expect(r.statusCode).toBe(400);
  });
});
