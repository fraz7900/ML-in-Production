// F-T-028-1401 reproduction (PR #83 head 31fdb49, Opus second review).
// Place in projects/yaarian/services/backend/src/ and run with YAARIAN_DB_TESTS=1 npx vitest run <file>.
// At 31fdb49 both cases pass. With the receipt binding removed from openReceipt (mutant "no-binding" in
// s2b-opus-mutate.py), both cases fail with 200, while the whole PR suite (consent-receipts.test.ts) still passes,
// because its cross-viewer and cross-friendship receipts always carry a generation that differs from the target side.
import { randomUUID } from "node:crypto";

import { CallConsentOffer, Friendship, FriendRequest, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("F-T-028-1401 receipt binding at equal generations", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let counter = 0;
  beforeAll(async () => { db = await isolatedDatabase(); app = buildApp({ ...db }); await app.ready(); }, 15_000);
  afterAll(async () => { await app?.close(); await db?.close(); }, 15_000);

  const send = (method: HTTPMethods, url: string, who?: RegisterResponse, payload?: object) => app.inject({
    method, url, ...(who && { headers: { authorization: `Bearer ${who.sessionToken}` } }), ...(payload && { payload }),
  });
  async function user() {
    const reply = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(), handle: `bind_probe_${++counter}`, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    });
    return RegisterResponse.parse(reply.json());
  }
  async function friendship(a: RegisterResponse, b: RegisterResponse) {
    const request = FriendRequest.parse((await send("POST", "/v1/friend-requests", a,
      { to: b.accountId, introPromptId: "new_here" })).json());
    await send("POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" });
    const items = (await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>().items;
    return Friendship.parse(items.find(item => item.friend === b.accountId)).id;
  }
  const get = async (who: RegisterResponse, id: string) =>
    CallConsentOffer.parse((await send("GET", `/v2/friendships/${id}/call-consent`, who)).json());
  const post = (who: RegisterResponse, id: string, receipt: string) =>
    send("POST", `/v2/friendships/${id}/call-consent/confirm`, who, { receipt });
  const confirmed = async (id: string) => (await db.pool.query(
    "SELECT consent_confirmed_revision_a, consent_confirmed_revision_b FROM friendships WHERE id = $1", [id])).rows[0];

  it("refuses a receipt for another friendship of the same viewer (both sides at generation 0)", async () => {
    const [viewer, first, second] = await Promise.all([user(), user(), user()]);
    const one = await friendship(viewer, first);
    const two = await friendship(viewer, second);
    const offer = await get(viewer, one);
    const result = await post(viewer, two, offer.receipt);
    expect(result.statusCode).toBe(409);
    expect(result.json()).toEqual({ error: "conflict" });
    expect(await confirmed(two)).toEqual({ consent_confirmed_revision_a: null, consent_confirmed_revision_b: null });
  });

  it("refuses the viewer's receipt when the friend posts it (both sides at generation 0)", async () => {
    const [viewer, friend] = await Promise.all([user(), user()]);
    const id = await friendship(viewer, friend);
    const offer = await get(viewer, id);
    const result = await post(friend, id, offer.receipt);
    expect(result.statusCode).toBe(409);
    expect(result.json()).toEqual({ error: "conflict" });
    expect(await confirmed(id)).toEqual({ consent_confirmed_revision_a: null, consent_confirmed_revision_b: null });
  });
});
