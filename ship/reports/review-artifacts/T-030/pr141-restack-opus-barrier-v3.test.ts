// PR #141 restack (Opus second reviewer, head cff8a16): main's D-190 restore barrier (era row FOR UPDATE, one shared budget)
// against a v3 consent PUT in flight. The v3 PUT takes the era row FOR SHARE as its first statement (readServingEra) and holds
// it to COMMIT. Here it is parked on the owner row (held by another transaction for 700 ms, under the 1 s v3 lock cap) while
// the barrier starts.
//   A: barrier budget 3 s -> the barrier waits for the PUT, the PUT commits under era 1 (200), then the barrier resets it.
//   B: barrier budget 300 ms -> consent_era_blocked, nothing stored, era stays 1, and the PUT still commits (200).
import { randomUUID } from "node:crypto";

import { newOpaqueId, OrderedConsentReply, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { enforceEraBarrier, EraBarrierBlocked } from "../../projects/yaarian/services/backend/src/consent/era.js";
import { transact } from "../../projects/yaarian/services/backend/src/db.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const path = (id: string) => `/v3/friendships/${id}/call-consent`;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

describe("PR #141 restack: D-190 barrier vs a v3 PUT in flight", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let counter = 0;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, log: () => undefined, config: { ...suite.config, CONSENT_ERA: 1, CONSENT_V3_ENABLED: true } });
  }, 15_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: HTTPMethods, url: string, who?: RegisterResponse, payload?: object) =>
    app.inject({ method, url, headers: { ...(who && { authorization: `Bearer ${who.sessionToken}` }) }, ...(payload && { payload }) });
  async function user() {
    const response = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `opus_rs_${++counter}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    expect(response.statusCode).toBe(201);
    return RegisterResponse.parse(response.json());
  }
  async function friends() {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, a.accountId, b.accountId]);
    return { id, a, b };
  }
  const put = (f: Awaited<ReturnType<typeof friends>>, writer: string, fields: object) =>
    send("PUT", path(f.id), f.a, { friendshipId: f.id, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: 0, era: 1, ...fields });
  const storedEra = async () => Number((await suite.pool.query("SELECT era FROM consent_era")).rows[0].era);
  const consentRows = async (id: string) => Number((await suite.pool.query("SELECT count(*) FROM consents WHERE friendship_id = $1", [id])).rows[0].count);
  // Scoped to this suite's own consent_era (regclass resolves through the suite's search_path): the test database is shared
  // with other suites, each with a consent_era in its own schema.
  const eraHolders = async () => Number((await suite.pool.query(`SELECT count(*) FROM pg_locks
    WHERE relation = 'consent_era'::regclass AND mode = 'RowShareLock' AND granted`)).rows[0].count);

  // Parks a v3 ON (writeSeq 2) on the owner row for `holdMs`, starts the barrier once the PUT holds the era row.
  async function race(barrierBudgetMs: number, holdMs = 700) {
    const f = await friends();
    const writer = randomUUID();
    expect((await put(f, writer, { enabled: false })).statusCode).toBe(200); // creates the owner and writer rows
    let release!: () => void;
    const done = new Promise<void>(resolve => { release = resolve; });
    let held!: () => void;
    const ready = new Promise<void>(resolve => { held = resolve; });
    const blocker = transact(suite.pool, async db => {
      await db.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [f.id, f.a.accountId]);
      held();
      await done;
    });
    await ready;
    const write = put(f, writer, { writeSeq: 2, base: 1 });
    // Wait until the PUT holds the era row FOR SHARE (RowShareLock on consent_era) before starting the barrier.
    for (let i = 0; i < 50 && (await eraHolders()) === 0; i++) await sleep(10);
    expect(await eraHolders()).toBeGreaterThan(0);
    const start = performance.now();
    const barrier = enforceEraBarrier(suite.pool, 2, { lockTimeoutMs: barrierBudgetMs })
      .then(result => ({ result, ms: performance.now() - start }), (error: unknown) => ({ error, ms: performance.now() - start }));
    await sleep(holdMs);
    release();
    await blocker;
    return { f, write: await write, barrier: await barrier };
  }

  it("A: the barrier waits for the v3 PUT holding the era row, then resets what it committed", async () => {
    try {
      const { f, write, barrier } = await race(3_000);
      expect(write.statusCode).toBe(200);
      expect(OrderedConsentReply.parse(write.json()).offer).toMatchObject({ mine: true, era: 1 });
      expect(barrier).toMatchObject({ result: { era: 2, reset: true } });
      expect(barrier.ms).toBeGreaterThanOrEqual(500); // it waited behind the PUT
      expect(await storedEra()).toBe(2);
      expect(await consentRows(f.id)).toBe(0); // the PUT's committed ON did not survive the barrier
    } finally {
      await suite.pool.query("UPDATE consent_era SET era = 1");
    }
  });

  it("B: a short barrier budget ends in consent_era_blocked, stores nothing, and the PUT still commits", async () => {
    const { f, write, barrier } = await race(300);
    expect(barrier).toHaveProperty("error");
    expect((barrier as { error: unknown }).error).toBeInstanceOf(EraBarrierBlocked);
    expect(barrier.ms).toBeLessThan(300 + 250 + 300); // budget + statement margin + scheduling slack
    expect(write.statusCode).toBe(200);
    expect(await storedEra()).toBe(1);
    expect(await consentRows(f.id)).toBe(1);
  });
});
