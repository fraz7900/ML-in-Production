// PR #172 review probe (passes on head): between `prepare` (era row and pair keys held) and the closure (the facts statement)
// one change is attempted. Changes that can commit must be fully in the offer, and the offer must confirm 200; changes that
// the held locks exclude (block, era change, legacy toggle) must still be waiting. Copy to services/backend/src/, YAARIAN_DB_TESTS=1.
import { randomUUID } from "node:crypto";

import { newOpaqueId, OrderedConsentReply, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { openReceipt } from "./consent/receipts.js";
import * as v3 from "./consent/v3.js";
import type { V3Delivery } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("PR 172 one change between prepare and the facts", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let delivery: V3Delivery;
  let counter = 0;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    const real = v3.orderedDelivery;
    vi.spyOn(v3, "orderedDelivery").mockImplementation(services => { delivery = real(services); return delivery; });
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
  }, 20_000);
  afterAll(async () => { vi.restoreAllMocks(); await app?.close(); await suite?.close(); }, 20_000);

  const user = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: {
    installId: randomUUID(), handle: `sch_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());
  const send = (method: "GET" | "PUT" | "POST", url: string, who: RegisterResponse, payload?: object, headers: Record<string, string> = {}) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${who.sessionToken}`, ...headers }, ...(payload && { payload }) });
  const path = (id: string) => `/v3/friendships/${id}/call-consent`;
  const write = (id: string, who: RegisterResponse, enabled: boolean) => send("PUT", path(id), who,
    { friendshipId: id, enabled, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 });

  async function run(change: (w: { id: string; v: RegisterResponse; f: RegisterResponse }) => Promise<unknown>, { warm = true, blocked = false } = {}) {
    const [v, f] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const id = newOpaqueId("fshp");
    await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), ${warm ? "now()" : "NULL"})`,
      [id, v.accountId, f.accountId]);
    if (warm) await suite.pool.query("INSERT INTO consents (friendship_id, account_id) VALUES ($1, $2)", [id, v.accountId]);
    const client = await suite.pool.connect();
    let pending: Promise<unknown> | undefined;
    try {
      await client.query("BEGIN");
      const closure = await delivery.prepare(client, v.accountId, id);
      let done = false;
      pending = change({ id, v, f }).finally(() => { done = true; });
      pending.catch(() => undefined);
      if (blocked) {
        await new Promise(resolve => setTimeout(resolve, 500));
        expect(done).toBe(false);
      } else await pending;
      const started = Date.now();
      const offer = await closure();
      await client.query("COMMIT");
      const opened = openReceipt(offer.receipt, v.accountId, id, 1)!;
      expect(opened.expiresAt).toBeGreaterThanOrEqual(started + 60_000);
      const { mine, mutual, warmedUp, ownVersion } = offer;
      const confirm = blocked ? undefined : (await send("POST", `${path(id)}/confirm`, v, { receipt: offer.receipt })).statusCode;
      return { mine, mutual, warmedUp, ownVersion, generation: opened.generation, confirm };
    } finally {
      await client.query("ROLLBACK");
      client.release();
      await pending?.catch(() => undefined);
    }
  }

  it("own OFF", async () => expect(await run(({ id, v }) => write(id, v, false)))
    .toEqual({ mine: false, mutual: false, warmedUp: true, ownVersion: 1, generation: "0", confirm: 200 }));
  it("friend ON", async () => expect(await run(({ id, f }) => write(id, f, true)))
    .toEqual({ mine: true, mutual: true, warmedUp: true, ownVersion: 0, generation: "0", confirm: 200 }));
  it("confirm", async () => expect(await run(async ({ id, v }) => {
    const { offer } = OrderedConsentReply.parse((await send("GET", path(id), v, undefined, { "consent-writer": randomUUID() })).json());
    expect((await send("POST", `${path(id)}/confirm`, v, { receipt: offer.receipt })).statusCode).toBe(200);
  })).toEqual({ mine: true, mutual: false, warmedUp: true, ownVersion: 0, generation: "1", confirm: 200 }));
  it("warm-up, then own ON", async () => expect(await run(async ({ id, v }) => {
    await suite.pool.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [id]);
    expect((await write(id, v, true)).statusCode).toBe(200);
  }, { warm: false })).toEqual({ mine: true, mutual: false, warmedUp: true, ownVersion: 1, generation: "0", confirm: 200 }));
  it("a block waits", async () => expect(await run(({ v, f }) => send("POST", "/v1/blocks", f, { accountId: v.accountId }), { blocked: true }))
    .toMatchObject({ mine: true, mutual: false, warmedUp: true, ownVersion: 0 }));
  it("a legacy toggle waits", async () => expect(await run(({ id, v }) => send("PUT", `/v1/friendships/${id}/call-consent`, v,
    { friendshipId: id, enabled: false }), { blocked: true })).toMatchObject({ mine: true, ownVersion: 0 }));
  it("an era change waits", async () => expect(await run(() => suite.pool.query("UPDATE consent_era SET changed_at = now()"), { blocked: true }))
    .toMatchObject({ mine: true, ownVersion: 0 }));
});
