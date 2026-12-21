// Round-2 Opus scratch probe (PR #141 at 47e1ab8): W5 release timing end to end, and no friend-toggle signal in timing.
import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { transact } from "../../projects/yaarian/services/backend/src/db.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const path = (id: string) => `/v3/friendships/${id}/call-consent`;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

describe("r2 timing", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let n = 0;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
  }, 15_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 15_000);
  const send = (method: HTTPMethods, url: string, who?: RegisterResponse, payload?: object, headers: Record<string, string> = {}) =>
    app.inject({ method, url, headers: { ...(who && { authorization: `Bearer ${who.sessionToken}` }), ...headers }, ...(payload && { payload }) });
  async function user() {
    const r = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `r2_opus_${++n}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    return RegisterResponse.parse(r.json());
  }
  async function friends() {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,now(),now())",
      [id, a.accountId, b.accountId]);
    return { id, a, b };
  }
  const put = (f: { id: string }, who: RegisterResponse, enabled = true) =>
    send("PUT", path(f.id), who, { friendshipId: f.id, enabled, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 });
  const get = (f: { id: string }, who: RegisterResponse) => send("GET", path(f.id), who, undefined, { "Consent-Writer": randomUUID() });
  async function timed<T>(p: () => Promise<T>) { const s = performance.now(); const v = await p(); return { v, ms: performance.now() - s }; }
  async function held<T>(ms: number, hold: (db: PoolClient) => Promise<unknown>, request: () => Promise<T>) {
    let release!: () => void; const done = new Promise<void>((r) => { release = r; });
    let ok!: () => void; const ready = new Promise<void>((r) => { ok = r; });
    const tx = transact(suite.pool, async (db) => { await hold(db); ok(); await done; });
    await ready;
    const s = performance.now();
    const settled = request().then((v) => ({ v, ms: performance.now() - s }));
    await sleep(ms); release(); await tx;
    return settled;
  }
  const ownerRow = (f: { id: string }, acct: string) => (db: PoolClient) =>
    db.query("SELECT 1 FROM consent_owners WHERE friendship_id=$1 AND account_id=$2 FOR UPDATE", [f.id, acct]);

  it("own owner row held 3 s: PUT answers 503 at ~t+2 s (not at the 1 s cap, not at 3 s), nothing committed", async () => {
    const f = await friends();
    await get(f, f.a); // creates the owner rows
    const { v, ms } = await held(3_000, ownerRow(f, f.a.accountId), () => put(f, f.a));
    console.log("T1", v.statusCode, Math.round(ms));
    expect(v.statusCode).toBe(503);
    expect(ms).toBeGreaterThan(1_900); expect(ms).toBeLessThan(2_400);
    const r = await suite.pool.query("SELECT own_version::int v FROM consent_owners WHERE friendship_id=$1 AND account_id=$2", [f.id, f.a.accountId]);
    expect(r.rows[0].v).toBe(0);
  });

  it("friend's owner row and friend's consents row held: viewer GET/PUT still 200 at ~t+2 s", async () => {
    const f = await friends();
    await get(f, f.b);
    const g = await held(1_800, ownerRow(f, f.b.accountId), () => get(f, f.a));
    const p = await held(1_800, ownerRow(f, f.b.accountId), () => put(f, f.a));
    console.log("T2", g.v.statusCode, Math.round(g.ms), p.v.statusCode, Math.round(p.ms));
    expect([g.v.statusCode, p.v.statusCode]).toEqual([200, 200]);
    // friend's ON committed, then an uncommitted friend OFF holding the consents row
    expect((await put(f, f.b)).statusCode).toBe(200);
    const q = await held(1_800, (db) => db.query("DELETE FROM consents WHERE friendship_id=$1 AND account_id=$2", [f.id, f.b.accountId]),
      () => get(f, f.a));
    console.log("T2b", q.v.statusCode, Math.round(q.ms), JSON.stringify(q.v.json().offer?.mutual));
    expect(q.v.statusCode).toBe(200);
    for (const ms of [g.ms, p.ms, q.ms]) { expect(ms).toBeGreaterThan(1_900); expect(ms).toBeLessThan(2_300); }
  });

  it("reply time does not depend on the friend's toggle (ON vs OFF), GET and PUT", async () => {
    const on = await friends(); const off = await friends();
    expect((await put(on, on.b)).statusCode).toBe(200);
    const rows: number[][] = [];
    for (let i = 0; i < 3; i++) {
      const [x, y] = await Promise.all([timed(() => get(on, on.a)), timed(() => get(off, off.a))]);
      rows.push([Math.round(x.ms), Math.round(y.ms)]);
    }
    const [pOn, pOff] = await Promise.all([timed(() => put(on, on.a)), timed(() => put(off, off.a))]);
    console.log("T3 get on/off", JSON.stringify(rows), "put on/off", Math.round(pOn.ms), Math.round(pOff.ms),
      pOn.v.json().offer.mutual, pOff.v.json().offer.mutual);
    for (const [a, b] of rows) expect(Math.abs(a - b)).toBeLessThan(50);
    expect(Math.abs(pOn.ms - pOff.ms)).toBeLessThan(50);
  });

  it("errors are held too: 404 stranger and 400 mismatch at ~t+2 s", async () => {
    const f = await friends(); const stranger = await user();
    const s = await timed(() => put(f, stranger));
    const m = await timed(() => send("PUT", path(f.id), f.a, { friendshipId: newOpaqueId("fshp"), enabled: true, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 }));
    const u = await timed(() => get(f, f.a).then(() => send("GET", path(f.id), undefined, undefined, { "Consent-Writer": randomUUID() })));
    console.log("T4", s.v.statusCode, Math.round(s.ms), m.v.statusCode, Math.round(m.ms), u.v.statusCode, Math.round(u.ms));
    expect([s.v.statusCode, m.v.statusCode]).toEqual([404, 400]);
    expect(s.ms).toBeGreaterThan(1_900); expect(m.ms).toBeGreaterThan(1_900);
  });
  it("chained sub-cap waits (era 0.9 s, owner 1.8 s, writer 2.7 s): PUT aborts 503 and commits nothing", async () => {
    const f = await friends();
    const writer = randomUUID();
    expect((await send("PUT", path(f.id), f.a, { friendshipId: f.id, enabled: false, writer, op: randomUUID(), writeSeq: 1, base: 0, era: 1 })).statusCode).toBe(200);
    const hold = (sql: string, args: unknown[], ms: number) => {
      let ok!: () => void; const ready = new Promise<void>((r) => { ok = r; });
      const tx = transact(suite.pool, async (db) => { await db.query(sql, args); ok(); await sleep(ms); });
      return { ready, tx };
    };
    const era = hold("SELECT 1 FROM consent_era FOR UPDATE", [], 900);
    const owner = hold("SELECT 1 FROM consent_owners WHERE friendship_id=$1 AND account_id=$2 FOR UPDATE", [f.id, f.a.accountId], 1_800);
    const w = hold("SELECT 1 FROM consent_writers WHERE friendship_id=$1 AND account_id=$2 AND writer=$3 FOR UPDATE", [f.id, f.a.accountId, writer], 2_700);
    await Promise.all([era.ready, owner.ready, w.ready]);
    const s = performance.now();
    const r = await send("PUT", path(f.id), f.a, { friendshipId: f.id, enabled: true, writer, op: randomUUID(), writeSeq: 2, base: 1, era: 1 });
    const ms = performance.now() - s;
    await Promise.all([era.tx, owner.tx, w.tx]);
    const v = (await suite.pool.query("SELECT own_version::int v FROM consent_owners WHERE friendship_id=$1 AND account_id=$2", [f.id, f.a.accountId])).rows[0].v;
    console.log("T5", r.statusCode, Math.round(ms), "ownVersion", v);
    expect(r.statusCode).toBe(503);
    expect(v).toBe(1);
  });
  it("mechanism of the flake: Date.now jumped +59 s while a request's transaction runs gives 503", async () => {
    const f = await friends();
    await get(f, f.a);
    const real = Date.now();
    let spy: ReturnType<typeof vi.spyOn> | undefined;
    const r = await held(300, ownerRow(f, f.a.accountId), () => {
      const p = put(f, f.a);
      setTimeout(() => { spy = vi.spyOn(Date, "now").mockReturnValue(real + 59_000); }, 150);
      return p;
    });
    spy?.mockRestore();
    console.log("T6", r.v.statusCode, Math.round(r.ms));
    expect(r.v.statusCode).toBe(503);
  });
});
