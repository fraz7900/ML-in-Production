// Adapted from ship/reports/review-artifacts/T-030/pr141-opus-repro.test.ts: only the import paths and the final
// assertions changed (the reviewer's file asserts the defect: 500 / 200 / 200; here each asserts the designed answer, so
// the file fails on 8d94bf1 and passes with the fix; 1223 issues its receipt at real-57 s instead of real-59 s because the GET is
// now held to t+2 s). Setup, timing and names are the reviewer's.
// Opus second review of PR #141 (T-030 slice 6a) at 8d94bf1: reproductions for F-T-030-1221..1223.
// Run from projects/yaarian/services/backend: npx vitest run data/pr141-opus/pr141-opus-repro.test.ts
// (copy into src/ and fix the import paths if your vitest include excludes data/).
import { randomUUID } from "node:crypto";

import { newOpaqueId, OrderedConsentReply, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Client, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { openReceipt } from "./consent/receipts.js";
import { transact } from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (id: string, version = 3) => `/v${version}/friendships/${id}/call-consent`;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

describe.skipIf(skipDbTests)("pr141 opus repro", { timeout: 30_000 }, () => {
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

  // F-T-030-1621: every backend test file shares this database (one schema per suite) and the files run in parallel, so another
  // file's request can be parked on ITS OWN consent_owners row with the same statement text. This plays that file: its own
  // schema, its own holder, one parked waiter.
  async function parkForeignWaiter() {
    const schema = `pr146_interferer_${randomUUID().replaceAll("-", "").slice(0, 12)}`;
    const holder = new Client({ connectionString: suite.config.DATABASE_URL });
    const waiter = new Client({ connectionString: suite.config.DATABASE_URL });
    await Promise.all([holder.connect(), waiter.connect()]);
    let parked: Promise<unknown> = Promise.resolve();
    try {
      await holder.query(`CREATE SCHEMA ${schema}`);
      for (const client of [holder, waiter]) await client.query(`SET search_path = ${schema}`);
      await holder.query("CREATE TABLE consent_owners (friendship_id text, account_id text, own_version bigint)");
      await holder.query("INSERT INTO consent_owners VALUES ('f', 'a', 0)");
      await holder.query("BEGIN");
      await holder.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", ["f", "a"]);
      const holderPid = Number((await holder.query("SELECT pg_backend_pid() AS pid")).rows[0].pid);
      parked = waiter.query("SELECT own_version::text FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", ["f", "a"]);
      await vi.waitFor(async () => {
        const waiting = await suite.pool.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [holderPid]);
        expect(waiting.rows[0].n).toBe(1);
      }, { timeout: 10_000, interval: 5 });
    } catch (error) {
      await stopForeignWaiter({ holder, waiter, schema, parked });
      throw error;
    }
    return { stop: () => stopForeignWaiter({ holder, waiter, schema, parked }) };
  }
  async function stopForeignWaiter({ holder, waiter, schema, parked }: { holder: Client; waiter: Client; schema: string; parked: Promise<unknown> }) {
    try {
      await holder.query("ROLLBACK").catch(() => undefined);
      await parked.catch(() => undefined);
      await holder.query(`DROP SCHEMA ${schema} CASCADE`);
    } finally {
      await Promise.all([holder.end(), waiter.end()]);
    }
  }

  // True once a backend of this database waits on a row lock taken by a consent_owners ... FOR UPDATE statement: the GET is
  // parked, so (in the pre-1221 order) it has already taken its warm-up snapshot. Observed in Postgres, not timed.
  const ownerLockWaiters = async () => Number((await suite.pool.query(
    `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'
       AND query LIKE '%FROM consent_owners%FOR UPDATE%'`)).rows[0].n);

  // F-T-030-1221 (W5): the warm-up snapshot is taken BEFORE the owner-row wait, so a consent ON that commits during the
  // wait yields mine=true with warmedUp=false; OrderedConsentOffer's refinement throws and GET answers 500.
  // Event-driven (F-T-030-1601): the parked GET has a 1 s lock cap and a 2 s ingress budget, so nothing here may spend wall
  // time while it waits. The ON (two messages, warm-up, the toggle: what a legacy ON writes) is made inside the holder's own
  // transaction and commits in the same instant as the lock release; the test releases once Postgres reports the GET parked.
  it("1221: GET answers 500 when an ON commits while it waits, after its warm-up snapshot", async () => {
    const f = await friends(false, 4); // one message each short of the default 5
    const hold = holdOwner(f.id, f.a.accountId, async db => {
      // Guard: the GET must be waiting behind THIS holder at the moment of release, or the test would pass without waiting.
      const blocked = await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))");
      expect(blocked.rows[0].n).toBe(1);
      await db.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $3, $4, 'hi', now()), ($2, $3, $5, 'hi', now())",
        [newOpaqueId("msg"), newOpaqueId("msg"), f.id, f.a.accountId, f.b.accountId]);
      await db.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [f.id]);
      await db.query("INSERT INTO consents VALUES ($1, $2) ON CONFLICT DO NOTHING", [f.id, f.a.accountId]);
    });
    await hold.ready;
    const pending = send("GET", path(f.id), f.a, undefined, { "Consent-Writer": randomUUID() });
    await vi.waitFor(async () => { expect(await ownerLockWaiters()).toBe(1); }, { timeout: 10_000, interval: 5 });
    hold.release();
    await hold.tx;
    const response = await pending;
    expect(response.statusCode).toBe(200); // a coherent reply: the warm-up is read after the owner-row wait
    const reply = OrderedConsentReply.parse(response.json());
    expect(reply.offer).toMatchObject({ mine: true, warmedUp: true }); // the ON that committed during the wait is what it read
  });

  // F-T-030-1621: an unrelated waiter, parked before the GET, must not release the holder early.
  it("1221: an unrelated owner-row waiter parked before the GET does not release the holder early", async () => {
    const f = await friends(false, 4);
    const hold = holdOwner(f.id, f.a.accountId, async db => {
      const blocked = await db.query("SELECT count(*)::int AS n FROM pg_stat_activity WHERE pg_backend_pid() = ANY(pg_blocking_pids(pid))");
      expect(blocked.rows[0].n).toBe(1); // the GET is waiting behind this holder when it is released
    });
    await hold.ready;
    const interferer = await parkForeignWaiter();
    try {
      const pending = send("GET", path(f.id), f.a, undefined, { "Consent-Writer": randomUUID() });
      await vi.waitFor(async () => { expect(await ownerLockWaiters()).toBe(1); }, { timeout: 10_000, interval: 5 });
      hold.release();
      await hold.tx;
      expect((await pending).statusCode).toBe(200);
    } finally {
      await interferer.stop();
    }
  });

  // F-T-030-1222 (W5): no 2 s budget after authentication, no 1 s lock cap: a PUT that waited 3 s still commits and answers 200.
  it("1222: a v3 PUT waits past t+2 s on a lock and still commits (W5: abort at zero, 503, roll back)", async () => {
    const f = await friends(true);
    const hold = holdOwner(f.id, f.a.accountId);
    await hold.ready;
    const pending = send("PUT", path(f.id), f.a, { friendshipId: f.id, enabled: true, writer: randomUUID(), op: randomUUID(),
      writeSeq: 1, base: 0, era: 1 });
    await sleep(3_000);
    hold.release();
    await hold.tx;
    const response = await pending;
    // (the reviewer's `elapsed` includes this test's own 3 s sleep, so the abort time is shown by the status and the rollback)
    expect(response.statusCode).toBe(503);
    const owner = await suite.pool.query("SELECT own_version::int AS v FROM consent_owners WHERE friendship_id = $1 AND account_id = $2",
      [f.id, f.a.accountId]);
    expect(owner.rows[0].v).toBe(0); // rolled back, nothing committed after the 2 s release point
  });

  // F-T-030-1223 (W5): confirm checks expiry against now, not the scheduled release t+2 s.
  it("1223: confirm accepts a receipt that expires before the scheduled release", async () => {
    const f = await friends(true);
    const real = Date.now();
    const spy = vi.spyOn(Date, "now").mockReturnValue(real - 57_000); // a receipt that expires ~3 s after `real`, issued by a GET held to t+2 s
    const issued = await send("GET", path(f.id), f.a, undefined, { "Consent-Writer": randomUUID() });
    spy.mockRestore();
    const { offer } = OrderedConsentReply.parse(issued.json());
    const remaining = openReceipt(offer.receipt, f.a.accountId, f.id, 1)!.expiresAt - Date.now();
    expect(remaining).toBeGreaterThan(0);
    expect(remaining).toBeLessThan(2_500);
    const confirmed = await send("POST", `${path(f.id)}/confirm`, f.a, { receipt: offer.receipt });
    expect(confirmed.statusCode).toBe(410); // W5: expiry <= scheduled release (t+2 s) gives 410
  });
});
