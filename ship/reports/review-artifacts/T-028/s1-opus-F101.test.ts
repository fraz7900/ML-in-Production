// F-T-028-101 reproduction (T-028 slice 1, Opus second review). Expected to FAIL at b626fe9.
// The CallSettings doc comment added by slice 1 says `PUT /v1/me/call-settings` takes a CallSettingsUpdate
// ("no revision: the client never sends one"), and design section 4 says request bodies never carry `revision`
// (strict). The backend still parses the PUT body with CallSettings, which slice 1 widened with an optional
// `revision`, so a body carrying a client-chosen revision is now accepted (200) and silently ignored, where the
// same body was a 400 before slice 1. Run from services/backend: npx vitest run data/s1-opus/F101.test.ts
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../src/app.js";
import { isolatedDatabase, skipDbTests } from "../../src/test-db.js";

describe.skipIf(skipDbTests)("F-T-028-101: call-settings PUT body must not accept a revision", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db, log: () => undefined });
    await app.ready();
  }, 15_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  }, 15_000);

  it("rejects a PUT body that carries revision (strict request body)", async () => {
    const registered = await app.inject({
      method: "POST", url: "/v1/accounts",
      payload: {
        installId: randomUUID(), handle: "f101_probe", clientVersion: "1.0.0",
        acceptedTermsVersion: "2026-12-16", declaredAdult: true,
      },
    });
    expect(registered.statusCode).toBe(201);
    const me = RegisterResponse.parse(registered.json());
    const put = await app.inject({
      method: "PUT", url: "/v1/me/call-settings",
      headers: { authorization: `Bearer ${me.sessionToken}` },
      payload: { receiveCalls: false, quietHours: null, revision: 999 },
    });
    // At b626fe9 this is 200 with body {receiveCalls:false, quietHours:null}: the revision is accepted and dropped.
    expect(put.statusCode).toBe(400);
  });
});
