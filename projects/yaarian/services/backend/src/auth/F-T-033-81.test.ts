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

  async function sessionRows(accountId: string) {
    return (await db.pool.query<{ token_hash: string; expires_at: string }>(
      "SELECT token_hash, expires_at::text FROM sessions WHERE account_id = $1",
      [accountId],
    )).rows;
  }

  const ROUTES = [["POST", "/v1/session/renew"], ["DELETE", "/v1/session"]] as const;
  const BODIES = [
    { name: "an object with a key", type: "application/json", body: '{"extra":true}', error: "invalid_request" },
    { name: "JSON null", type: "application/json", body: "null", error: "invalid_request" },
    { name: "an empty object", type: "application/json", body: "{}", error: "invalid_request" },
    { name: "an empty array", type: "application/json", body: "[]", error: "invalid_request" },
    { name: "a text body", type: "text/plain", body: "hello", error: "invalid_request" },
    // Fastify's JSON parser refuses this one itself, before the handler runs.
    { name: "no body with a JSON content type", type: "application/json", body: undefined, error: "bad_request" },
  ];

  describe.each(ROUTES)("%s %s", (method, url) => {
    it.each(BODIES)("refuses $name and leaves the session row unchanged and usable", async ({ type, body, error }) => {
      const u = await registerUser("refused");
      const before = await sessionRows(u.accountId);
      expect(before).toHaveLength(1);

      const headers = { authorization: `Bearer ${u.sessionToken}`, "content-type": type };
      const injected = await app.inject({ method, url, headers, ...(body === undefined ? {} : { payload: body }) });
      expect(injected.statusCode).toBe(400);
      expect(injected.json()).toEqual({ error });
      const sent = await fetch(`http://127.0.0.1:${port}${url}`, { method, headers, ...(body === undefined ? {} : { body }) });
      expect(sent.status).toBe(400);
      expect(await sent.json()).toEqual({ error });

      expect(await sessionRows(u.accountId)).toEqual(before);
      expect((await send("GET", "/v1/me/profile", u.sessionToken)).statusCode).toBe(200);
    });

    it("refuses a body before looking up the session", async () => {
      const r = await send(method, url, "not-a-session-token", { extra: true });
      expect(r.statusCode).toBe(400);
    });
  });

  it("does not spend the renewal budget on refused renewals", async () => {
    const u = await registerUser("budget");
    for (let i = 0; i < 11; i += 1) {
      expect((await send("POST", "/v1/session/renew", u.sessionToken, { extra: true })).statusCode).toBe(400);
    }
    for (let i = 0; i < 10; i += 1) {
      expect((await send("POST", "/v1/session/renew", u.sessionToken)).statusCode).toBe(200);
    }
    expect((await send("POST", "/v1/session/renew", u.sessionToken)).statusCode).toBe(429);
  });
});
