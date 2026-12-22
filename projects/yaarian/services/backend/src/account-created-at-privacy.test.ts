// T-034 S1, acceptance test 3: the account creation date is stored but never leaves the server in a profile or discovery
// response (PROJECT.md privacy rule).
import { randomUUID } from "node:crypto";

import { DiscoveryPage, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

// A date no random id or token can spell, so finding it in a body means the column leaked under any key.
const MARKER = "1999-01-02";

describe.skipIf(skipDbTests)("account creation date stays on the server", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;

  beforeAll(async () => {
    db = await isolatedDatabase();
    app = buildApp({ ...db });
    await app.ready();
  }, 40_000);

  afterAll(async () => {
    await app?.close();
    await db?.close();
  });

  async function register(handle: string) {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
      installId: randomUUID(), handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    } });
    expect(response.statusCode).toBe(201);
    return RegisterResponse.parse(response.json());
  }

  it("is in no own-profile, other-profile or discovery response", async () => {
    const me = await register("date_viewer");
    const other = await register("date_other");
    const authorization = `Bearer ${me.sessionToken}`;
    for (const user of [me, other]) {
      const saved = await app.inject({ method: "PUT", url: "/v1/me/profile",
        headers: { authorization: `Bearer ${user.sessionToken}` }, payload: { interests: [], languages: ["en"] } });
      expect(saved.statusCode).toBe(200);
    }
    const dated = await db.pool.query("UPDATE accounts SET created_at = $1", [`${MARKER}T03:04:05Z`]);
    expect(dated.rowCount).toBe(2);

    const own = await app.inject({ method: "GET", url: "/v1/me/profile", headers: { authorization } });
    const theirs = await app.inject({ method: "GET", url: `/v1/profiles/${other.accountId}`, headers: { authorization } });
    const discovery = await app.inject({ method: "GET", url: "/v1/discovery?languages=en", headers: { authorization } });
    const updated = await app.inject({ method: "PUT", url: "/v1/me/profile", headers: { authorization },
      payload: { interests: [], languages: ["en"] } });
    // The other account is really in the page, so the checks below look at a card and not at an empty list.
    expect(DiscoveryPage.parse(discovery.json()).items.map((item) => item.accountId)).toEqual([other.accountId]);
    for (const response of [own, theirs, discovery, updated]) {
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toMatch(/created_?at/i);
      expect(response.body).not.toContain(MARKER);
    }
  });
});
