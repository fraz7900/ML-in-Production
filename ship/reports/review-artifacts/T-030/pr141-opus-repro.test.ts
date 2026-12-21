// Opus second review of PR #141 (T-030 slice 6a) at 8d94bf1: reproductions for F-T-030-1221..1223.
// Run from projects/yaarian/services/backend: npx vitest run data/pr141-opus/pr141-opus-repro.test.ts
// (copy into src/ and fix the import paths if your vitest include excludes data/).
import { randomUUID } from "node:crypto";

import { newOpaqueId, OrderedConsentReply, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../src/app.js";
import { openReceipt } from "../../src/consent/receipts.js";
import { transact } from "../../src/db.js";
import { isolatedDatabase } from "../../src/test-db.js";

const path = (id: string, version = 3) => `/v${version}/friendships/${id}/call-consent`;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

describe("pr141 opus repro", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let counter = 0;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
  }, 15_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: HTTPMethods, url: string, who?: RegisterResponse, payload?: object, headers: Record<string, string> = {}) =>
    app.inject({ method, url, headers: { ...(who && { authorization: `Bearer ${who.sessionToken}` }), ...headers }, ...(payload && { payload }) });
  async function user() {
    const response = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `opus_repro_${++counter}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    return RegisterResponse.parse(response.json());
  }
  async function friends(warmed: boolean, messagesEach = 0) {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), $4)",
      [id, a.accountId, b.accountId, warmed ? new Date() : null]);
    for (let i = 0; i < messagesEach; i++) for (const s of [a, b]) await message(id, s.accountId);
    return { id, a, b };
  }
  const message = (id: string, sender: string) => suite.pool.query(
    "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'hi', now())", [newOpaqueId("msg"), id, sender]);
  // Hold the viewer's consent_owners row FOR UPDATE (what any concurrent v3 write or confirm of that viewer holds).
  function holdOwner(friendship: string, account: string, during: (db: PoolClient) => Promise<void> = async () => undefined) {
    let release!: () => void;
    const done = new Promise<void>(resolve => { release = resolve; });
    let held!: () => void;
    const ready = new Promise<void>(resolve => { held = resolve; });
    const tx = transact(suite.pool, async db => {
      await db.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [friendship, account]);
      held();
      await done;
      await during(db);
    });
    return { ready, release, tx };
  }

  // F-T-030-1221 (W5): the warm-up snapshot is taken BEFORE the owner-row wait, so a consent ON that commits during the
  // wait yields mine=true with warmedUp=false; OrderedConsentOffer's refinement throws and GET answers 500.
  it("1221: GET answers 500 when an ON commits while it waits, after its warm-up snapshot", async () => {
    const f = await friends(false, 4); // one message each short of the default 5
    const hold = holdOwner(f.id, f.a.accountId);
    await hold.ready;
    const pending = send("GET", path(f.id), f.a, undefined, { "Consent-Writer": randomUUID() });
    await sleep(300); // GET has read the friendship and counted 4+4, and now waits on the owner row
    await message(f.id, f.a.accountId);
    await message(f.id, f.b.accountId);
    // A real legacy ON (allowed in dev/test alongside v3, which is where v3 runs): it warms the friendship and enables A.
    const legacy = await send("PUT", path(f.id, 2), f.a, { friendshipId: f.id, enabled: true });
    expect(legacy.statusCode).toBe(200);
    hold.release();
    await hold.tx;
    const response = await pending;
    expect(response.statusCode).toBe(500); // design: a coherent reply (warm-up re-read, or 200 with warmedUp:true)
  });

  // F-T-030-1222 (W5): no 2 s budget after authentication, no 1 s lock cap: a PUT that waited 3 s still commits and answers 200.
  it("1222: a v3 PUT waits past t+2 s on a lock and still commits (W5: abort at zero, 503, roll back)", async () => {
    const f = await friends(true);
    const hold = holdOwner(f.id, f.a.accountId);
    await hold.ready;
    const started = performance.now();
    const pending = send("PUT", path(f.id), f.a, { friendshipId: f.id, enabled: true, writer: randomUUID(), op: randomUUID(),
      writeSeq: 1, base: 0, era: 1 });
    await sleep(3_000);
    hold.release();
    await hold.tx;
    const response = await pending;
    const elapsed = performance.now() - started;
    expect(elapsed).toBeGreaterThan(2_900);
    expect(response.statusCode).toBe(200);
    const owner = await suite.pool.query("SELECT own_version::int AS v FROM consent_owners WHERE friendship_id = $1 AND account_id = $2",
      [f.id, f.a.accountId]);
    expect(owner.rows[0].v).toBe(1); // committed after the 2 s release point
    // The offer's expiry is sealed at seal time (t+3 s+60 s), not t+60 s.
    const { offer } = OrderedConsentReply.parse(response.json());
    const opened = openReceipt(offer.receipt, f.a.accountId, f.id, 1)!;
    expect(opened.expiresAt - Date.now()).toBeGreaterThan(59_000); // W5 bound would be <= 57 s here
  });

  // F-T-030-1223 (W5): confirm checks expiry against now, not the scheduled release t+2 s.
  it("1223: confirm accepts a receipt that expires before the scheduled release", async () => {
    const f = await friends(true);
    const real = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(real - 59_000); // issue a receipt that expires ~1 s from now
    const issued = await send("GET", path(f.id), f.a, undefined, { "Consent-Writer": randomUUID() });
    spy.mockRestore();
    const { offer } = OrderedConsentReply.parse(issued.json());
    const remaining = openReceipt(offer.receipt, f.a.accountId, f.id, 1)!.expiresAt - Date.now();
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThan(2_000);
    const confirmed = await send("POST", `${path(f.id)}/confirm`, f.a, { receipt: offer.receipt });
    expect(confirmed.statusCode).toBe(200); // W5: expiry <= scheduled release (t+2 s) must give 410
  });
});
