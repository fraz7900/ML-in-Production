// Round-3 Opus probe (PR #141 at dc59749): the onSend hold (non-v3 routes, double send, 413/415), the post-503 work of the
// 1242 race, a slow body alone, and vitest's grouping of plain `it` between `it.concurrent` tests (F-T-030-1261).
// Run from projects/yaarian/services/backend: npx vitest run --root <worktree>/data/r3-opus probe.test.ts
import { randomUUID } from "node:crypto";
import { Readable } from "node:stream";

import { newOpaqueId, OrderedConsentReply, RegisterResponse } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

const v3 = (id: string) => `/v3/friendships/${id}/call-consent`;
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const slowBody = (ms: number, text: string) => Readable.from((async function* () { await sleep(ms); yield Buffer.from(text); })());

describe("r3 onSend hold and 1242 race", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  const logs: string[] = [];
  const sends = new Map<string, number>();
  let n = 0;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, log: (line) => logs.push(line), config: { ...suite.config, CONSENT_V3_ENABLED: true } });
    // Counts onSend invocations per request; registered after the app's own hooks, so it runs after the hold.
    app.addHook("onSend", async (request, _reply, payload) => { sends.set(request.id, (sends.get(request.id) ?? 0) + 1); return payload; });
  }, 15_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: HTTPMethods, url: string, who?: RegisterResponse, extra: Record<string, unknown> = {}) =>
    app.inject({ method, url, headers: { ...(who && { authorization: `Bearer ${who.sessionToken}` }), "content-type": "application/json",
      ...((extra.headers as object) ?? {}) }, ...(extra.payload !== undefined && { payload: extra.payload as string }) });
  async function user() {
    const r = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle: `r3_opus_${++n}`,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(r.json());
  }
  async function friends() {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1,$2,$3,now(),now())",
      [id, a.accountId, b.accountId]);
    return { id, a, b };
  }
  const timed = async <T>(run: () => Promise<T>) => { const s = performance.now(); const r = await run(); return { r, ms: performance.now() - s }; };

  it("non-v3 routes are not held: v1/v2 consent and a non-consent route answer a malformed body at once", async () => {
    const f = await friends();
    for (const url of [`/v1/friendships/${f.id}/call-consent`, `/v2/friendships/${f.id}/call-consent`, `/v2/friendships/${f.id}/call-consent/confirm`]) {
      const method = url.endsWith("confirm") ? "POST" : "PUT";
      const { r, ms } = await timed(() => send(method, url, f.a, { payload: "{" }));
      console.log(`[r3] ${method} ${url.replace(f.id, ":id")} malformed -> ${r.statusCode} in ${ms.toFixed(1)} ms`);
      expect(r.statusCode).toBe(400);
      expect(ms).toBeLessThan(500);
    }
    const { r, ms } = await timed(() => send("POST", "/v1/accounts", undefined, { payload: "{" }));
    console.log(`[r3] POST /v1/accounts malformed -> ${r.statusCode} in ${ms.toFixed(1)} ms`);
    expect(ms).toBeLessThan(500);
  });

  it("v3 early errors (400 malformed, 415, 413, 401 no auth) are held to t+2 s, sent once, and no double-send warning", async () => {
    const f = await friends();
    const cases: Array<[string, HTTPMethods, string, Record<string, unknown>]> = [
      ["400 malformed PUT", "PUT", v3(f.id), { payload: "{" }],
      ["400 malformed confirm", "POST", `${v3(f.id)}/confirm`, { payload: "{" }],
      ["415 text/plain", "PUT", v3(f.id), { payload: "x", headers: { "content-type": "text/plain" } }],
      ["413 2 MiB", "PUT", v3(f.id), { payload: JSON.stringify({ x: "a".repeat(2 * 1024 * 1024) }) }],
    ];
    for (const [label, method, url, extra] of cases) {
      const { r, ms } = await timed(() => send(method, url, f.a, extra));
      console.log(`[r3] ${label} -> ${r.statusCode} ${r.body} in ${ms.toFixed(1)} ms`);
      expect(ms).toBeGreaterThanOrEqual(1950);
      expect(ms).toBeLessThan(2300);
    }
    const ok = await timed(() => send("GET", v3(f.id), f.a, { headers: { "consent-writer": randomUUID() } }));
    console.log(`[r3] GET ok -> ${ok.r.statusCode} in ${ok.ms.toFixed(1)} ms`);
    expect(OrderedConsentReply.parse(ok.r.json()).offer.mine).toBe(false);
    expect(ok.ms).toBeLessThan(2300);
    expect([...sends.values()].every((c) => c === 1)).toBe(true);
    expect(logs.filter((l) => /already sent|FST_ERR_REP_ALREADY_SENT/i.test(l))).toEqual([]);
  });

  it("1242 race: after the 503, no pool checkout or transaction starts; only the dropped rate check is still pending", async () => {
    const f = await friends();
    const got = await send("GET", v3(f.id), f.a, { headers: { "consent-writer": randomUUID() } });
    const { offer } = OrderedConsentReply.parse(got.json());
    const gen = async () => (await suite.pool.query("SELECT generation::text AS g FROM consent_owners WHERE friendship_id = $1 AND account_id = $2",
      [f.id, f.a.accountId])).rows[0]?.g;
    const before = await gen();
    let rateDoneAt = 0;
    const rate = vi.spyOn(RateLimiter.prototype, "check").mockImplementationOnce(async () => { await sleep(1200); rateDoneAt = performance.now(); });
    const connect = vi.spyOn(suite.pool, "connect");
    try {
      const start = performance.now();
      const r = await app.inject({ method: "POST", url: `${v3(f.id)}/confirm`, headers: { authorization: `Bearer ${f.a.sessionToken}`,
        "content-type": "application/json" }, payload: slowBody(1500, JSON.stringify({ receipt: offer.receipt })) });
      const replyAt = performance.now();
      const connectsAtReply = connect.mock.calls.length;
      await sleep(1500);
      const lateConnects = connect.mock.calls.length - connectsAtReply; // read before gen(), whose pool.query also connects
      console.log(`[r3] 1242 race: ${r.statusCode} at ${(replyAt - start).toFixed(0)} ms; rate check settled at ${(rateDoneAt - start).toFixed(0)} ms; ` +
        `pool.connect calls after reply: ${lateConnects}; generation ${before} -> ${await gen()}`);
      expect(r.statusCode).toBe(503);
      expect(replyAt - start).toBeLessThan(2250);
      expect(rateDoneAt).toBeGreaterThan(replyAt); // the rate check is still running after the 503 (dropped result)
      expect(lateConnects).toBe(0);
      expect(await gen()).toBe(before);
    } finally { rate.mockRestore(); connect.mockRestore(); }
  });

  it("a slow body alone (2.5 s) answers after the body, not at t+2 s (informational)", async () => {
    const f = await friends();
    const body = JSON.stringify({ friendshipId: f.id, enabled: true, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 });
    const start = performance.now();
    const r = await app.inject({ method: "PUT", url: v3(f.id), headers: { authorization: `Bearer ${f.a.sessionToken}`,
      "content-type": "application/json" }, payload: slowBody(2500, body) });
    console.log(`[r3] slow body 2.5 s -> ${r.statusCode} ${r.body} in ${(performance.now() - start).toFixed(0)} ms`);
  });
});

describe("r3 vitest grouping: a plain it never overlaps an it.concurrent", () => {
  const spans: Record<string, [number, number]> = {};
  const span = (name: string, ms: number) => async () => { const s = performance.now(); await sleep(ms); spans[name] = [s, performance.now()]; };
  it.concurrent("c1", span("c1", 300));
  it("s1", span("s1", 300));
  it.concurrent("c2", span("c2", 300));
  it.concurrent("c3", span("c3", 300));
  it("s2", span("s2", 300));
  it.concurrent("c4", span("c4", 300));
  it("check", () => {
    const overlap = (a: string, b: string) => spans[a]![0] < spans[b]![1] && spans[b]![0] < spans[a]![1];
    console.log(`[r3] grouping c2/c3 overlap=${overlap("c2", "c3")}; serial overlaps=${["c1", "c2", "c3", "c4"].flatMap((c) => ["s1", "s2"].map((s) => overlap(c, s)))}`);
    for (const s of ["s1", "s2"]) for (const c of ["c1", "c2", "c3", "c4"]) expect(overlap(s, c)).toBe(false);
  });
});
