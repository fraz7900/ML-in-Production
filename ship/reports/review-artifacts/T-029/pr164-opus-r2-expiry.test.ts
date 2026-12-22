// PR #164 (T-029 S5b) Opus round 2, re-pointed copy of pr164-opus-expiry.test.ts (the wait moved from the UPDATE to the row lock before it): confirm checks the receipt's expiry before its last wait (the friendship row of its UPDATE).
import { randomUUID } from "node:crypto";

import { CallConsentOffer, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("PR164 opus r2 expiry", { timeout: 30_000 }, () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  beforeAll(async () => { db = await isolatedDatabase(); app = buildApp({ ...db }); await app.ready(); }, 20_000);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await db?.close(); }, 20_000);
  const send = (method: "GET" | "POST", url: string, who?: RegisterResponse, payload?: object) => app.inject({ method, url,
    ...(who && { headers: { authorization: `Bearer ${who.sessionToken}` } }), ...(payload && { payload }) });
  const user = async (handle: string) => RegisterResponse.parse((await send("POST", "/v1/accounts", undefined, { installId: randomUUID(),
    handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true })).json());

  it("a receipt that expires while confirm waits for the friendship row is refused with 410", async () => {
    const [v, f] = [await user("expiry_v"), await user("expiry_f")];
    const requestId = (await send("POST", "/v1/friend-requests", v, { to: f.accountId, introPromptId: "new_here" })).json<{ id: string }>().id;
    await send("POST", `/v1/friend-requests/${requestId}/actions`, f, { requestId, action: "accept" });
    const id = (await db.pool.query<{ id: string }>("SELECT id FROM friendships")).rows[0]!.id;
    const { receipt } = CallConsentOffer.parse((await send("GET", `/v2/friendships/${id}/call-consent`, v)).json());
    const holder = await db.pool.connect();
    await holder.query("BEGIN");
    await holder.query("SELECT 1 FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [id]);
    const pending = send("POST", `/v2/friendships/${id}/call-consent/confirm`, v, { receipt });
    await expect.poll(async () => (await db.pool.query<{ n: number }>(
      "SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock' AND (query LIKE '%consent_confirmed_revision%' OR query LIKE '%FROM friendships%FOR NO KEY UPDATE%')")).rows[0]!.n).toBe(1);
    vi.spyOn(Date, "now").mockReturnValue(Date.now() + 61_000);
    await holder.query("ROLLBACK");
    holder.release();
    const { statusCode } = await pending;
    console.log(`PROBE F: ${statusCode}`);
    expect(statusCode).toBe(410);
  });
});
