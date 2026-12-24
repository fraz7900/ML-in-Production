// T-030 slice 6a (design #106 section 11 W2/W3/W4, 11.4 route halves; lock-coupling-design section 3; D-182): the v3
// consent routes on real Postgres. v3 is behind CONSENT_V3_ENABLED; the legacy routes stay the only writer otherwise.
import { randomUUID } from "node:crypto";

import {
  CallConsentConfirmed, CallConsentOffer, newOpaqueId, OrderedConsentConflict, OrderedConsentReply, RegisterResponse,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import { vi } from "vitest";
import * as database from "./db.js";
import { enforceEraBarrier } from "./consent/era.js";
import { openReceipt } from "./consent/receipts.js";
import { lockCallKey, lockPairKeys, transact } from "./db.js";
import { judgedRounds, watchStandstill } from "./judged-rounds.js";
import { holdWait } from "./pr139-lock-wait.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (id: string, version = 3) => `/v${version}/friendships/${id}/call-consent`;
const sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));

// Every v3 request is held to t+2 s (W5), so the tests run concurrently, each on its own friendship. A test that patches something
// every test shares runs alone (plain `it`, never `it.concurrent`; vitest never overlaps it with a concurrent test): the 1201 test
// (a global `dbNow` spy), the 1203 test (a global `Date.now` that jumps +59 s, which fails the budget of any request in flight,
// F-T-030-1261), the era tests (the stored era), the 1241/1242 tests (a rate-limiter spy) and the 1262 test (the era row lock).
describe.skipIf(skipDbTests)("T-030 slice 6a v3 consent routes (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let counter = 0;
  const logs: string[] = [];
  const build = (era: number, enabled = true) => buildApp({ ...suite, log: line => logs.push(line),
    config: { ...suite.config, CONSENT_ERA: era, CONSENT_V3_ENABLED: enabled } });
  beforeAll(async () => { suite = await isolatedDatabase(); app = build(1); }, 15_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: HTTPMethods, url: string, who?: RegisterResponse, payload?: object, headers: Record<string, string> = {},
    target = app) => target.inject({ method, url, headers: { ...(who && { authorization: `Bearer ${who.sessionToken}` }), ...headers },
    ...(payload && { payload }) });
  async function user() {
    const response = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `v3_route_${++counter}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true });
    expect(response.statusCode).toBe(201);
    return RegisterResponse.parse(response.json());
  }
  async function friends(warmed: boolean | "computed" = true) {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    const since = warmed === "computed" ? "now() - interval '25 hours'" : "now()";
    await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, ${since}, $4)`,
      [id, a.accountId, b.accountId, warmed === true ? new Date() : null]);
    if (warmed === "computed") {
      for (const sender of [a, b]) {
        await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'hi', now())",
          [newOpaqueId("msg"), id, sender.accountId]);
      }
    }
    return { id, a, b };
  }
  type Friends = Awaited<ReturnType<typeof friends>>;
  type Who = RegisterResponse;
  it("1241 W5 holds malformed JSON errors to release", async () => {
    const f = await friends();
    const start = performance.now();
    const result = await app.inject({ method: "PUT", url: path(f.id), headers: {
      authorization: `Bearer ${f.a.sessionToken}`, "content-type": "application/json" }, payload: "{" });
    expect(result.statusCode).toBe(400);
    expect(performance.now() - start).toBeGreaterThanOrEqual(1950);
  });

  it("1242 W5 bounds confirm rate check after slow body", async () => {
    const f = await friends();
    const { offer } = reply(await get(f, f.a));
    const { RateLimiter } = await import("./limits.js");
    const { Readable } = await import("node:stream");
    const rate = vi.spyOn(RateLimiter.prototype, "check").mockImplementationOnce(async () => { await sleep(1200); });
    try {
      const start = performance.now();
      const result = await app.inject({ method: "POST", url: path(f.id) + "/confirm", headers: {
        authorization: `Bearer ${f.a.sessionToken}`, "content-type": "application/json" },
        payload: Readable.from((async function* () { await sleep(1500); yield Buffer.from(JSON.stringify({receipt: offer.receipt})); })()) });
      expect(rate).toHaveBeenCalled();
      expect(result.statusCode).toBe(503);
      expect(performance.now() - start).toBeLessThan(2250);
    } finally { rate.mockRestore(); }
  });


  it("F-T-030-1201 GET stays coherent when a concurrent ON crosses warm-up", async () => {
    const f = await friends(false);
    await suite.pool.query("UPDATE friendships SET since = now() - interval '25 hours' WHERE id = $1", [f.id]);
    const now = database.dbNow;
    const pause = vi.spyOn(database, "dbNow").mockImplementationOnce(async db => {
      const snapshotTime = await now(db);
      for (const sender of [f.a, f.b]) {
        await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1,$2,$3,'hi',now())",
          [newOpaqueId("msg"), f.id, sender.accountId]);
      }
      // Adapted from the reviewer's `reply(await put(...))`: a v3 PUT is held to t+2 s and queues behind the owner row this GET now
      // holds, so it cannot run inside the GET. A legacy-style ON (a consents row, as the v2 route writes it) can, and is the same race.
      await suite.pool.query("INSERT INTO consents (friendship_id, account_id) VALUES ($1, $2)", [f.id, f.a.accountId]);
      return snapshotTime;
    });
    try {
      const response = await get(f, f.a);
      expect(pause).toHaveBeenCalled();
      reply(response);
    } finally { pause.mockRestore(); }
  });

  it.concurrent("F-T-030-1202 refuses a PUT parked past the two-second ingress budget without committing it", async () => {
    const f = await friends();
    const holder = await suite.pool.connect();
    await holder.query("BEGIN");
    let pending;
    try {
      await holder.query("SELECT 1 FROM consent_owners WHERE friendship_id=$1 AND account_id=$2 FOR UPDATE", [f.id, f.a.accountId]);
      pending = put(f, f.a, randomUUID()).then(r => r);
      await sleep(2500);
    } finally {
      await holder.query("ROLLBACK");
      holder.release();
    }
    expect.soft((await pending).statusCode).toBe(503);
    expect(await counts(f)).toEqual({ writers: 0, ops: 0, version: 0 });
  });

  it("F-T-030-1203 releases GET at the W5 deadline and checks confirm against scheduled release", async () => {
    const f = await friends();
    const start = performance.now();
    const { offer } = reply(await get(f, f.a));
    expect.soft(performance.now() - start).toBeGreaterThanOrEqual(1950);
    const issuedBy = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(issuedBy + 59000);
    try {
      const result = await send("POST", `${path(f.id)}/confirm`, f.a, { receipt: offer.receipt });
      expect(result.statusCode).toBe(410);
    } finally { clock.mockRestore(); }
  });

  const body = (f: Friends, writer: string, fields: object = {}) =>
    ({ friendshipId: f.id, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: 0, era: 1, ...fields });
  const put = (f: Friends, who: Who, writer: string, fields: object = {}, target = app) =>
    send("PUT", path(f.id), who, body(f, writer, fields), {}, target);
  const get = (f: Friends, who: Who, writer = randomUUID(), target = app) =>
    send("GET", path(f.id), who, undefined, { "Consent-Writer": writer }, target);
  const reply = (response: Awaited<ReturnType<typeof send>>) => {
    expect(response.statusCode).toBe(200);
    return OrderedConsentReply.parse(response.json());
  };
  const conflict = (response: Awaited<ReturnType<typeof send>>) => {
    expect(response.statusCode).toBe(409);
    const json = response.json();
    const parsed = OrderedConsentConflict.parse(json);
    expect(Object.keys(json).sort()).toEqual(["era", "error", "high", "ownVersion", "reason"]);
    return parsed;
  };
  // Runs `request` while another transaction holds what `hold` takes, releases it after `ms`, and returns the response.
  async function heldFor<T>(ms: number, hold: (tx: PoolClient) => Promise<void>, request: () => Promise<T>): Promise<T> {
    let release!: () => void;
    const done = new Promise<void>(resolve => { release = resolve; });
    let held!: () => void;
    const ready = new Promise<void>(resolve => { held = resolve; });
    const tx = transact(suite.pool, async db => { await hold(db); held(); await done; });
    await ready;
    const running = request();
    await sleep(ms);
    release();
    await tx;
    return running;
  }
  const ownerRow = (f: Friends) => (db: PoolClient) => db.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE",
    [f.id, f.a.accountId]).then(() => undefined);
  const counts = async (f: Friends) => (await suite.pool.query<{ ops: number; writers: number; version: number }>(`
    SELECT (SELECT count(*)::int FROM consent_ops WHERE friendship_id = $1) AS ops,
      (SELECT count(*)::int FROM consent_writers WHERE friendship_id = $1) AS writers,
      (SELECT coalesce(sum(own_version), 0)::int FROM consent_owners WHERE friendship_id = $1) AS version`, [f.id])).rows[0]!;

  it.concurrent("GET answers a strict reply with era, ownVersion and a high scoped to the writer; the header is required", async () => {
    const f = await friends();
    const writer = randomUUID();
    expect(reply(await put(f, f.a, writer, { writeSeq: 4 })).high).toBe(4);
    const mine = reply(await get(f, f.a, writer));
    expect(mine).toMatchObject({ high: 4, offer: { mine: true, mutual: false, warmedUp: true, era: 1, ownVersion: 1 } });
    expect(reply(await get(f, f.a)).high).toBe(0);
    expect((await send("GET", path(f.id), f.a)).statusCode).toBe(400);
    expect((await send("GET", path(f.id), f.a, undefined, { "Consent-Writer": "not-a-uuid" })).statusCode).toBe(400);
    expect((await send("GET", path(f.id), undefined, undefined, { "Consent-Writer": writer })).statusCode).toBe(401);
  });

  it.concurrent("never shows the friend's toggle: counters and offers move only with the viewer's own writes (privacy)", async () => {
    const f = await friends();
    const before = reply(await get(f, f.a)).offer;
    reply(await put(f, f.b, randomUUID()));
    const after = reply(await get(f, f.a)).offer;
    expect(after).toMatchObject({ mine: false, mutual: false, ownVersion: before.ownVersion });
    const own = reply(await put(f, f.a, randomUUID()));
    expect(own.offer).toMatchObject({ mine: true, mutual: true, ownVersion: 1 });
    expect(reply(await get(f, f.b)).offer.ownVersion).toBe(1);
    reply(await put(f, f.a, randomUUID(), { enabled: false }));
    expect(reply(await get(f, f.b)).offer).toMatchObject({ mine: true, mutual: false, ownVersion: 1 });
  });

  it.concurrent("refuses with a strict 409 for each reason, and only unseen and warmup commit the writer's high and op", async () => {
    const f = await friends();
    const w = randomUUID();
    const op = randomUUID();
    reply(await put(f, f.a, w, { op, writeSeq: 2 }));
    const base = await counts(f);
    expect(conflict(await put(f, f.a, w, { op, writeSeq: 3 }))).toMatchObject({ error: "conflict", reason: "duplicate", high: 2, ownVersion: 1, era: 1 });
    expect(conflict(await put(f, f.a, w, { writeSeq: 2 }))).toMatchObject({ reason: "sequence", high: 2 });
    expect(conflict(await put(f, f.a, w, { writeSeq: 9, era: 2 }))).toMatchObject({ reason: "era", high: 2 });
    expect(await counts(f)).toEqual(base);
    const other = randomUUID();
    expect(conflict(await put(f, f.a, other, { writeSeq: 5, base: 7 }))).toMatchObject({ reason: "unseen", high: 5, ownVersion: 1 });
    expect(await counts(f)).toEqual({ ...base, ops: base.ops + 1, writers: base.writers + 1 });
    const cold = await friends(false);
    expect(conflict(await put(cold, cold.a, randomUUID()))).toMatchObject({ error: "not_warmed_up", reason: "warmup" });
    expect((await counts(cold)).ops).toBe(1);
  });

  it.concurrent("fences an ON behind another writer's OFF the installation has not seen (concurrent OFF beats ON, 1981)", async () => {
    const f = await friends();
    const [w1, w2] = [randomUUID(), randomUUID()];
    reply(await put(f, f.a, w1));
    reply(await put(f, f.a, w1, { enabled: false, writeSeq: 2, base: 1 }));
    expect(conflict(await put(f, f.a, w2, { base: 1 }))).toMatchObject({ reason: "unseen" });
    expect(reply(await put(f, f.a, w2, { writeSeq: 2, base: 2 })).offer.mine).toBe(true);
  });

  it.concurrent("computes warm-up from a snapshot and never persists warmed_up_at from a v3 route", async () => {
    const f = await friends("computed");
    expect(reply(await get(f, f.a)).offer.warmedUp).toBe(true);
    expect(reply(await put(f, f.a, randomUUID())).offer).toMatchObject({ mine: true, warmedUp: true });
    expect((await suite.pool.query("SELECT warmed_up_at FROM friendships WHERE id = $1", [f.id])).rows[0].warmed_up_at).toBeNull();
  });

  it.concurrent("answers 404 for strangers and removed friendships, 400 for a path/body mismatch, and keeps the writer and op out of replies and logs", async () => {
    const f = await friends();
    const stranger = await user();
    expect((await put(f, stranger, randomUUID())).statusCode).toBe(404);
    expect((await get(f, stranger)).statusCode).toBe(404);
    expect((await send("PUT", path(f.id), f.a, { ...body(f, randomUUID()), friendshipId: newOpaqueId("fshp") })).statusCode).toBe(400);
    expect((await send("PUT", path(f.id), f.a, { ...body(f, randomUUID()), extra: 1 })).statusCode).toBe(400);
    const [writer, op] = [randomUUID(), randomUUID()];
    const ok = await put(f, f.a, writer, { op });
    const refused = await put(f, f.a, writer, { op, writeSeq: 2 });
    const header = await get(f, f.a, writer);
    for (const text of [ok.body, refused.body, header.body, JSON.stringify(ok.headers), JSON.stringify(header.headers), logs.join("\n")]) {
      expect(text).not.toContain(writer);
      expect(text).not.toContain(op);
    }
    await suite.pool.query("UPDATE friendships SET removed_at = now() WHERE id = $1", [f.id]);
    expect((await put(f, f.a, randomUUID())).statusCode).toBe(404);
  });

  it.concurrent("confirms a v3 offer against the owner row, per era and per protocol, once", async () => {
    const f = await friends();
    const { offer } = reply(await put(f, f.a, randomUUID()));
    const confirm = (who: Who, receipt: string, version = 3) => send("POST", `${path(f.id, version)}/confirm`, who, { receipt });
    const v2 = CallConsentOffer.parse((await send("GET", path(f.id, 2), f.a)).json());
    expect((await confirm(f.a, v2.receipt)).statusCode).toBe(409);
    expect((await confirm(f.b, offer.receipt)).statusCode).toBe(409);
    expect((await confirm(f.a, offer.receipt, 2)).statusCode).toBe(409);
    const ok = await confirm(f.a, offer.receipt);
    expect(CallConsentConfirmed.parse(ok.json())).toEqual({ revision: 1 });
    expect((await confirm(f.a, offer.receipt)).statusCode).toBe(409);
    expect((await send("POST", `${path(f.id)}/confirm`, f.a, { receipt: offer.receipt, extra: 1 })).statusCode).toBe(400);
    const owner = (await suite.pool.query(`SELECT confirmed_revision::int AS revision, generation::int AS generation FROM consent_owners
      WHERE friendship_id = $1 AND account_id = $2`, [f.id, f.a.accountId])).rows[0];
    expect(owner).toEqual({ revision: 1, generation: 1 });
    const legacy = (await suite.pool.query("SELECT consent_confirmed_revision_a AS a, consent_confirmed_revision_b AS b FROM friendships WHERE id = $1", [f.id])).rows[0];
    expect(legacy).toEqual({ a: null, b: null });
  });

  it("fences the era over HTTP: a stale process serves nothing, and a restore resets, refuses old-era writes and receipts (2043)", async () => {
    const f = await friends();
    const { offer } = reply(await put(f, f.a, randomUUID()));
    await enforceEraBarrier(suite.pool, 2);
    const stale = await get(f, f.a);
    expect(stale.statusCode).toBe(503);
    expect((await put(f, f.a, randomUUID(), { writeSeq: 9 })).statusCode).toBe(503);
    const restored = build(2);
    try {
      expect(reply(await get(f, f.a, randomUUID(), restored)).offer).toMatchObject({ mine: false, mutual: false, era: 2, ownVersion: 0 });
      expect(conflict(await put(f, f.a, randomUUID(), {}, restored))).toMatchObject({ reason: "era", era: 2 });
      expect((await send("POST", `${path(f.id)}/confirm`, f.a, { receipt: offer.receipt }, {}, restored)).statusCode).toBe(409);
      expect(reply(await put(f, f.a, randomUUID(), { era: 2 }, restored)).offer).toMatchObject({ mine: true, era: 2, ownVersion: 1 });
    } finally {
      await restored.close();
      await suite.pool.query("UPDATE consent_era SET era = 1"); // the other tests share this database
    }
  });

  it.concurrent("OFF takes the call key shared and the live calls FOR SHARE; ON takes neither, and OFF never ends a call", async () => {
    const f = await friends();
    const w = randomUUID();
    reply(await put(f, f.a, w));
    // The lock is held 1.5 s, longer than the 1 s lock cap of the consent budget: a request that needs it answers 503 (rolled
    // back) at the cap, one that does not need it answers 200 at its t+2 s release.
    const statusUnder = async (hold: (tx: PoolClient) => Promise<void>, request: () => Promise<{ statusCode: number }>) =>
      (await heldFor(1_500, hold, request)).statusCode;
    const keys = (db: PoolClient) => lockPairKeys(db, [f.a.accountId, f.b.accountId], "shared");
    const callExclusive = async (db: PoolClient) => {
      await keys(db);
      await lockCallKey(db, [f.a.accountId, f.b.accountId], "exclusive");
    };
    expect(await statusUnder(callExclusive, () => put(f, f.a, randomUUID(), { writeSeq: 1, base: 1 }))).toBe(200);
    expect(await statusUnder(callExclusive, () => put(f, f.a, w, { enabled: false, writeSeq: 2 }))).toBe(503);
    expect((await counts(f)).version).toBe(2);
    const callId = newOpaqueId("call");
    await suite.pool.query(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      VALUES ($1, $2, $3, $4, 'ringing', now(), now() + interval '60 seconds')`, [callId, f.id, f.a.accountId, f.b.accountId]);
    const mint = (db: PoolClient) => db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [callId]).then(() => undefined);
    expect(await statusUnder(mint, () => put(f, f.a, randomUUID(), { enabled: false, writeSeq: 1, base: 3 }))).toBe(503);
    expect((await counts(f)).version).toBe(2);
    expect(reply(await put(f, f.a, randomUUID(), { enabled: false, base: 2 })).offer.mine).toBe(false);
    expect((await suite.pool.query("SELECT state FROM calls WHERE id = $1", [callId])).rows[0].state).toBe("ringing");
  });

  // Judged against the moment COMMIT is sent, not against a short time: ingress comes before the wait, so before that
  // moment; an expiry sealed after the wait comes no earlier than it, however late the reply to COMMIT is.
  it.concurrent.each([
    // The expiry limit is COMMIT plus 60 s, so only an early COMMIT sees an expiry a few hundred ms too late.
    { hold: "short hold", holdMs: 100, judgesExpiry: true },
    // A consent lock wait may take 1 s: a server that gives it much less answers 503.
    { hold: "long hold", holdMs: 700, judgesExpiry: false },
  ])("$hold: seals the offer expiry at t+60 s from ingress however long the lock wait (W5, F-T-030-1202)",
    ({ holdMs, judgesExpiry }) => judgedRounds(async () => {
      const f = await friends();
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await ownerRow(f)(holder);
        const before = Date.now();
        let settled = false;
        const stood = watchStandstill();
        const running = put(f, f.a, randomUUID()).finally(() => { settled = true; });
        const held = await holdWait(holder, holdMs, () => !settled, before);
        const response = await running;
        const stoodMs = stood();
        const heldMs = held.letGo - before;
        const waitedMs = held.letGo - held.began;
        const expiresAt = () => openReceipt(reply(response).offer.receipt, f.a.accountId, f.id, 1)!.expiresAt;
        return {
          // The consent budget gives a lock wait 1 s; a lock let go later than that into the wait rightly answers 503,
          // and so may a process that stood still over 0.5 s, or a release and a standstill that together reach 1.4 s:
          // the request has 2 s in all. A wait that was not seen is excused only by looks
          // far enough apart to have missed that 1 s, or by a 503: the request's 2 s ran out before it reached the row.
          late: !held.seen
            ? (held.gapMs > 900 ? `${held.gapMs} ms without a look for the wait on the owner row`
              : response.statusCode === 503 ? "the request gave up (503) before a wait on the owner row was seen" : undefined)
            : waitedMs >= 1_000 ? `the owner row was let go ${Math.round(waitedMs)} ms into the wait`
            : heldMs + stoodMs >= 1_400 ? `let go ${heldMs} ms after the request, and stood still ${stoodMs} ms`
            : stoodMs > 500 ? `the test process stood still ${stoodMs} ms` : undefined,
          never: () => {
            // Lateness can turn a right reply into 503, never into anything else.
            expect([200, 503]).toContain(response.statusCode);
            if (response.statusCode !== 200 || !judgesExpiry) return;
            expect(expiresAt() - before).toBeGreaterThanOrEqual(59_900);
            if (held.seen) expect(expiresAt()).toBeLessThan(held.commitAsked + 60_000);
          },
          inTime: () => {
            expect(held.seen, "no lock wait seen on the owner row").toBe(true);
            expect(response.statusCode).toBe(200);
          },
        };
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    }));

  it("matrix", async () => {
    const block = (ms: number) => { const end = Date.now() + ms; while (Date.now() < end); };
    type R = Record<string, any>;
    let R: R = {};
    const original = async (_note: string[]) => {
    const f = await friends();
    const before = Date.now();
    const { offer } = reply(await heldFor(700, ownerRow(f), () => put(f, f.a, randomUUID())));
    const expiresAt = openReceipt(offer.receipt, f.a.accountId, f.id, 1)!.expiresAt;
    expect(expiresAt - before).toBeLessThanOrEqual(60_000 + 150); // sealed after a 0.7 s wait it would be 60.7 s
    expect(expiresAt - before).toBeGreaterThanOrEqual(59_900);
    };
    const r608 = (note: string[]) => judgedRounds(async () => {
      const f = await friends();
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await ownerRow(f)(holder);
        const before = Date.now();
        let settled = false;
        const stood = watchStandstill();
        const running = put(f, f.a, randomUUID()).finally(() => { settled = true; });
        const held = await holdWait(holder, 100, () => !settled, before);
        if (R.stand) block(R.stand);
        if (R.stand2) { await sleep(60); block(R.stand2); }
        const response = await running;
        const stoodMs = stood();
        note.push(`${response.statusCode} held ${held.letGo - before} stood ${stoodMs}`);
        const heldMs = held.letGo - before;
        const expiresAt = () => openReceipt(reply(response).offer.receipt, f.a.accountId, f.id, 1)!.expiresAt;
        return {
          // The consent budget gives a lock wait 1 s; a lock let go later than that rightly answers 503, and so may a
          // process that stood still over 0.5 s of the request's 2 s. A wait that was not seen is excused only by looks
          // far enough apart to have missed that 1 s, or by a 503: the request's 2 s ran out before it reached the row.
          late: !held.seen
            ? (held.gapMs > 900 ? `${held.gapMs} ms without a look for the wait on the owner row`
              : response.statusCode === 503 ? "the request gave up (503) before a wait on the owner row was seen" : undefined)
            : heldMs >= 1_000 ? `the owner row was let go after ${heldMs} ms`
            : stoodMs > 500 ? `the test process stood still ${stoodMs} ms` : undefined,
          never: () => {
            if (response.statusCode !== 200) return;
            expect(expiresAt() - before).toBeGreaterThanOrEqual(59_900);
            if (held.seen) expect(expiresAt()).toBeLessThan(held.commitAsked + 60_000);
          },
          inTime: () => {
            expect(held.seen, "no lock wait seen on the owner row").toBe(true);
            expect(response.statusCode).toBe(200);
          },
        };
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    });
    const r873 = (note: string[]) => judgedRounds(async () => {
      const f = await friends();
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await ownerRow(f)(holder);
        const before = Date.now();
        let settled = false;
        const stood = watchStandstill();
        const running = put(f, f.a, randomUUID()).finally(() => { settled = true; });
        // 700 ms of the 1 s a consent lock wait may take: a server that gives it less answers 503.
        const held = await holdWait(holder, 700, () => !settled, before);
        if (R.stand) block(R.stand);
        if (R.stand2) { await sleep(60); block(R.stand2); }
        const response = await running;
        const stoodMs = stood();
        note.push(`${response.statusCode} held ${held.letGo - before} stood ${stoodMs}`);
        const heldMs = held.letGo - before;
        const waitedMs = held.letGo - held.began;
        const expiresAt = () => openReceipt(reply(response).offer.receipt, f.a.accountId, f.id, 1)!.expiresAt;
        return {
          // The consent budget gives a lock wait 1 s; a lock let go later than that into the wait rightly answers 503,
          // and so may one let go 1.4 s after the request, or a process that stood still over 0.5 s: the request has
          // 2 s in all. A wait that was not seen is excused only by looks
          // far enough apart to have missed that 1 s, or by a 503: the request's 2 s ran out before it reached the row.
          late: !held.seen
            ? (held.gapMs > 900 ? `${held.gapMs} ms without a look for the wait on the owner row`
              : response.statusCode === 503 ? "the request gave up (503) before a wait on the owner row was seen" : undefined)
            : waitedMs >= 1_000 ? `the owner row was let go ${waitedMs} ms into the wait`
            : heldMs >= 1_400 ? `the owner row was let go ${heldMs} ms after the request`
            : stoodMs > 500 ? `the test process stood still ${stoodMs} ms` : undefined,
          never: () => {
            // Lateness can turn a right reply into 503, never into anything else.
            expect([200, 503]).toContain(response.statusCode);
            if (response.statusCode !== 200) return;
            expect(expiresAt() - before).toBeGreaterThanOrEqual(59_900);
            if (held.seen) expect(expiresAt()).toBeLessThan(held.commitAsked + 60_000);
          },
          inTime: () => {
            expect(held.seen, "no lock wait seen on the owner row").toBe(true);
            expect(response.statusCode).toBe(200);
          },
        };
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    });
    const head = (holdMs: number, judgesExpiry: boolean) => (note: string[]) => judgedRounds(async () => {
      const f = await friends();
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await ownerRow(f)(holder);
        const before = Date.now();
        let settled = false;
        const stood = watchStandstill();
        const running = put(f, f.a, randomUUID()).finally(() => { settled = true; });
        const held = await holdWait(holder, holdMs, () => !settled, before);
        if (R.stand) block(R.stand);
        if (R.stand2) { await sleep(60); block(R.stand2); }
        const response = await running;
        const stoodMs = stood();
        note.push(`${response.statusCode} held ${held.letGo - before} stood ${stoodMs}`);
        const heldMs = held.letGo - before;
        const waitedMs = held.letGo - held.began;
        const expiresAt = () => openReceipt(reply(response).offer.receipt, f.a.accountId, f.id, 1)!.expiresAt;
        return {
          // The consent budget gives a lock wait 1 s; a lock let go later than that into the wait rightly answers 503,
          // and so may a process that stood still over 0.5 s, or a release and a standstill that together reach 1.4 s:
          // the request has 2 s in all. A wait that was not seen is excused only by looks
          // far enough apart to have missed that 1 s, or by a 503: the request's 2 s ran out before it reached the row.
          late: !held.seen
            ? (held.gapMs > 900 ? `${held.gapMs} ms without a look for the wait on the owner row`
              : response.statusCode === 503 ? "the request gave up (503) before a wait on the owner row was seen" : undefined)
            : waitedMs >= 1_000 ? `the owner row was let go ${Math.round(waitedMs)} ms into the wait`
            : heldMs + stoodMs >= 1_400 ? `let go ${heldMs} ms after the request, and stood still ${stoodMs} ms`
            : stoodMs > 500 ? `the test process stood still ${stoodMs} ms` : undefined,
          never: () => {
            // Lateness can turn a right reply into 503, never into anything else.
            expect([200, 503]).toContain(response.statusCode);
            if (response.statusCode !== 200 || !judgesExpiry) return;
            expect(expiresAt() - before).toBeGreaterThanOrEqual(59_900);
            if (held.seen) expect(expiresAt()).toBeLessThan(held.commitAsked + 60_000);
          },
          inTime: () => {
            expect(held.seen, "no lock wait seen on the owner row").toBe(true);
            expect(response.statusCode).toBe(200);
          },
        };
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    });
    const repair = (holdMs: number) => (note: string[]) => judgedRounds(async () => {
      const f = await friends();
      const holder = await suite.pool.connect();
      try {
        await holder.query("BEGIN");
        await ownerRow(f)(holder);
        const before = Date.now();
        let settled = false;
        const stood = watchStandstill();
        const running = put(f, f.a, randomUUID()).finally(() => { settled = true; });
        const held = await holdWait(holder, holdMs, () => !settled, before);
        if (R.stand) block(R.stand);
        if (R.stand2) { await sleep(60); block(R.stand2); }
        const response = await running;
        const stoodMs = stood();
        note.push(`${response.statusCode} held ${held.letGo - before} stood ${stoodMs}`);
        const heldMs = held.letGo - before;
        const waitedMs = held.letGo - held.began;
        const expiresAt = () => openReceipt(reply(response).offer.receipt, f.a.accountId, f.id, 1)!.expiresAt;
        return {
          // The consent budget gives a lock wait 1 s; a lock let go later than that into the wait rightly answers 503,
          // and so may a process that stood still over 0.5 s, or a release and a standstill that together reach 1.4 s:
          // the request has 2 s in all. A wait that was not seen is excused only by looks
          // far enough apart to have missed that 1 s, or by a 503: the request's 2 s ran out before it reached the row.
          late: !held.seen
            ? (held.gapMs > 900 ? `${held.gapMs} ms without a look for the wait on the owner row`
              : response.statusCode === 503 ? "the request gave up (503) before a wait on the owner row was seen" : undefined)
            : waitedMs >= 1_000 ? `the owner row was let go ${Math.round(waitedMs)} ms into the wait`
            : heldMs + stoodMs >= 1_400 ? `let go ${heldMs} ms after the request, and stood still ${stoodMs} ms`
            : stoodMs > 500 ? `the test process stood still ${stoodMs} ms` : undefined,
          never: () => {
            // Lateness can turn a right reply into 503, never into anything else.
            expect([200, 503]).toContain(response.statusCode);
            if (response.statusCode !== 200) return;
            expect(expiresAt() - before).toBeGreaterThanOrEqual(59_900);
            if (held.seen) expect(expiresAt()).toBeLessThan(held.commitAsked - holdMs + 60_000);
          },
          inTime: () => {
            expect(held.seen, "no lock wait seen on the owner row").toBe(true);
            expect(response.statusCode).toBe(200);
          },
        };
      } finally {
        await holder.query("ROLLBACK");
        holder.release();
      }
    });
    const forms: Record<string, (note: string[]) => Promise<void>> = {
      original, r608, r873, short: head(100, true), long: head(700, false), repair100: repair(100), repair700: repair(700),
    };
    const faults: Record<string, R> = {
      clean: {},
      late500: { at: (t: number) => t + 500 },
      late200: { at: (t: number) => t + 200 },
      early500: { at: (t: number) => t - 500 },
      ttl30: { at: (t: number) => t - 30_000 },
      afterWait: { at: () => Date.now() },
      restampLongWait: { at: (t: number, waited: number) => (waited > 500 ? Date.now() : t) },
      retryRestamp: { cap: 500, retry: true },
      halfWait: { at: (t: number, waited: number) => t + waited / 2 },
      minusWait: { at: (t: number, waited: number) => t - waited },
      cap500: { cap: 500 },
      cap650: { cap: 650 },
      cap50: { cap: 50 },
      fail500LongWait: { failAfter: 500 },
    };
    const delays: Record<string, R> = {
      pauses: { approach: 600, stand: 450, after: 100, stand2: 450 },
      stand450: { stand: 450 },
      approach500: { approach: 500 },
      after900: { after: 900 },
      after1100: { after: 1_100 },
    };
    // Many registrations from one address: without this the limiter answers 429 after a few faults.
    const { RateLimiter } = await import("./limits.js");
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined as never);
    // These two were plain in the first run (faults-first.log) and need no second one.
    delete faults.early500;
    delete faults.ttl30;
    const pick = process.env.REVIEW_SET === "delays" ? delays : faults;
    for (const [fault, set] of Object.entries(pick)) {
      R = set;
      (globalThis as any).review = set;
      const play = async ([form, run]: [string, (note: string[]) => Promise<void>]) => {
        const note: string[] = [];
        const result = await run(note).then(() => "green", (e: Error) => `RED ${e.message.split("\n")[0]!.slice(0, 90)}`);
        console.log(`MATRIX ${fault} | ${form} | ${result} | ${note.join(" ; ")}`);
      };
      // One after the other: a standstill stops the whole process, so it would hit the other forms too.
      if (pick === delays) for (const entry of Object.entries(forms).slice(2, 7)) await play(entry);
      // At most three beside each other, so that they do not queue for the pool.
      else for (const [from, to] of [[0, 3], [3, 5], [5, 7]]) await Promise.all(Object.entries(forms).slice(from, to).map(play));
    }
    (globalThis as any).review = {};
  }, 600_000);

  it.concurrent("is not mounted when the switch is off: 404 for the v3 routes, the v2 route unchanged", async () => {
    const off = build(1, false);
    try {
      const f = await friends();
      expect((await get(f, f.a, randomUUID(), off)).statusCode).toBe(404);
      expect((await put(f, f.a, randomUUID(), {}, off)).statusCode).toBe(404);
      expect((await send("POST", `${path(f.id)}/confirm`, f.a, { receipt: "x" }, {}, off)).statusCode).toBe(404);
      expect((await send("GET", path(f.id, 2), f.a, undefined, {}, off)).statusCode).toBe(200);
    } finally {
      await off.close();
    }
  });

  // F-T-030-1262 (Opus round 2 probe 'chained sub-cap waits'): three locks, each released inside the 1 s lock cap but 0.9 s
  // apart, so only the cumulative 2 s ingress budget (not the per-lock cap) ends the PUT. Serial: it holds the shared era row.
  it("1262 the cumulative 2 s budget ends a PUT whose chained waits are each under the 1 s cap, and it rolls back", async () => {
    const f = await friends();
    const writer = randomUUID();
    expect(reply(await put(f, f.a, writer, { enabled: false, writeSeq: 1, base: 0 })).offer.ownVersion).toBe(1);
    const hold = (sql: string, args: unknown[], ms: number) => {
      let ready!: () => void;
      const held = new Promise<void>(resolve => { ready = resolve; });
      const tx = transact(suite.pool, async db => { await db.query(sql, args); ready(); await sleep(ms); });
      return { held, tx };
    };
    const era = hold("SELECT 1 FROM consent_era FOR UPDATE", [], 900);
    const owner = hold("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [f.id, f.a.accountId], 1_800);
    const row = hold("SELECT 1 FROM consent_writers WHERE friendship_id = $1 AND account_id = $2 AND writer = $3 FOR UPDATE",
      [f.id, f.a.accountId, writer], 2_700);
    await Promise.all([era.held, owner.held, row.held]);
    const start = performance.now();
    const result = await put(f, f.a, writer, { enabled: true, writeSeq: 2, base: 1 });
    const elapsed = performance.now() - start;
    await Promise.all([era.tx, owner.tx, row.tx]);
    expect(result.statusCode).toBe(503);
    expect(elapsed).toBeGreaterThanOrEqual(1_950);
    expect(elapsed).toBeLessThan(2_500);
    expect((await counts(f)).version).toBe(1);
  });
});
