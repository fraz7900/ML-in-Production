// T-029 S2b (design section 3 "Mutual rise: the notice job"; consultant answers recorded in the task report): the per-pair notice
// job is the only producer of rises of v3 writes. The pair's "generation pair" is the stamp pair (consent_owners.write_stamp of
// side a, of side b): it changes only on a real toggle. `announced` (pair_notice) is the stamp pair already announced; a write
// that returns mutual records its own side's `reply_seen` (consent_owners) = the stamp pair it saw. Rise: mutual, both active,
// stamp pair <> announced -> set `announced`, then the friend hint and the consent.mutual push to each side whose reply_seen
// differs. Fall: nothing. Legacy ON keeps its in-request rise and writes `announced`, so the job does not repeat it.
// H-144: the pair is mutual and announced; F turns OFF then ON before the jobs run; exactly one new rise is emitted.
import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { enforceEraBarrier } from "./consent/era.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (id: string, version = 3) => `/v${version}/friendships/${id}/call-consent`;
const until = async (condition: () => boolean | Promise<boolean>, ms = 6_000) => {
  for (const start = Date.now(); !await condition(); await new Promise<void>(resolve => setTimeout(resolve, 20))) {
    if (Date.now() - start > ms) throw new Error("timed out");
  }
};

describe.skipIf(skipDbTests)("T-029 S2b notice job (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  const pushes: Array<{ account: string; kind: string }> = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true }, push: {
      standard: async (account, payload) => { pushes.push({ account, kind: payload.kind }); },
      voip: async () => undefined,
    } });
    port = await startServer(app, 0);
  }, 15_000);
  afterAll(async () => { for (const socket of app?.websocketServer.clients ?? []) socket.terminate(); await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: "GET" | "PUT" | "POST", url: string, who: RegisterResponse, payload?: object) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${who.sessionToken}` }, ...(payload && { payload }) });
  async function user() {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `notice_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }
  async function friends() {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, a!.accountId, b!.accountId]);
    return { id, a: a!, b: b!, writers: new Map<string, { writer: string; seq: number }>() };
  }
  type Friends = Awaited<ReturnType<typeof friends>>;
  // One writer per account; its sequence only grows.
  function v3(f: Friends, who: RegisterResponse, enabled: boolean) {
    const entry = f.writers.get(who.accountId) ?? { writer: randomUUID(), seq: 0 };
    f.writers.set(who.accountId, entry);
    return send("PUT", path(f.id), who, { friendshipId: f.id, enabled, writer: entry.writer, op: randomUUID(), writeSeq: ++entry.seq, base: 0, era: 1 });
  }
  const legacy = (f: Friends, who: RegisterResponse, enabled: boolean) =>
    send("PUT", path(f.id, 1), who, { friendshipId: f.id, enabled });
  async function watch(who: RegisterResponse, protocol = "yaarian.v3") {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [protocol, who.sessionToken]);
    const frames: Array<Record<string, unknown>> = [];
    socket.addEventListener("message", event => { frames.push(JSON.parse(String(event.data)) as Record<string, unknown>); });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    return { frames, mutualHints: () => frames.filter(frame => frame.type === "consent.updated" && JSON.stringify(frame).includes('"mutual":true')) };
  }
  const mutualPushes = (who: RegisterResponse) => pushes.filter(push => push.account === who.accountId && push.kind === "consent.mutual").length;
  const notice = async (f: Friends) => (await suite.pool.query<{ announced_a: string; announced_b: string }>(
    "SELECT announced_a::text, announced_b::text FROM pair_notice WHERE friendship_id = $1", [f.id])).rows[0]!;
  const stamps = async (f: Friends) => (await suite.pool.query<{ write_stamp: string }>(
    `SELECT o.write_stamp::text FROM consent_owners o JOIN friendships fr ON fr.id = o.friendship_id
     WHERE o.friendship_id = $1 ORDER BY (o.account_id = fr.account_a) DESC`, [f.id])).rows.map(row => row.write_stamp);

  // Lock order (design section 3): a legacy write takes A, P exclusive, C, the notice row and the own owner row; the job takes R,
  // the notice row and plain reads, and no P. The legacy writes of BOTH sides race each other and a v3 write while the queue is
  // running; every request must commit (no deadlock 40P01 or lock timeout surfacing as a 500), and no job may fail: the job's
  // errors are caught by the queue, so the guard counts them (F-T-029-1544/1561). It must also have seen jobs run.
  it("P-deadlock guard: legacy writes of both sides racing each other and v3 writes while jobs run: all 200, no job failure", async () => {
    const f = await friends();
    const before = app.notice.counters();
    // One request per account at a time (the per-viewer admission slots would answer 503 otherwise).
    for (let round = 0; round < 8; round++) {
      const replies = [
        ...await Promise.all([legacy(f, f.a, round % 3 !== 0), legacy(f, f.b, round % 2 === 0)]),
        ...await Promise.all([v3(f, f.a, round % 2 === 1), legacy(f, f.b, round % 3 === 0)]),
        ...await Promise.all([legacy(f, f.a, round % 2 === 0), v3(f, f.b, round % 3 !== 0)]),
      ];
      expect(replies.map(reply => reply.statusCode), JSON.stringify(replies.map(reply => reply.body))).toEqual(replies.map(() => 200));
    }
    // End deterministically mutual (F-T-029-1582): both sides ON after the race, so the stamp assertion below always runs.
    expect((await legacy(f, f.a, true)).statusCode).toBe(200);
    // A legacy ON writes `announced` itself, so the last rise is a v3 write (F-T-029-1603/1621): only the job announces it.
    expect((await v3(f, f.b, false)).statusCode).toBe(200);
    expect((await v3(f, f.b, true)).statusCode).toBe(200);
    await app.notice.drain();
    const after = app.notice.counters();
    expect(after.failures - before.failures).toBe(0);
    expect(after.runs - before.runs).toBeGreaterThan(0);
    // What the job leaves behind: a mutual pair has announced = its stamp pair (nothing left for another job to do).
    const { rows } = await suite.pool.query<{ mutual: boolean }>(
      "SELECT count(*) = 2 AS mutual FROM consents WHERE friendship_id = $1", [f.id]);
    expect(rows[0]!.mutual, "1582 final stamp assertion must be exercised").toBe(true);
    expect(await notice(f)).toEqual({ announced_a: (await stamps(f))[0], announced_b: (await stamps(f))[1] });
  });

  it("H-144: mutual and announced; F turns OFF then ON before the jobs run; exactly one new rise, to V only", async () => {
    const f = await friends();
    const [v, fr] = [f.a, f.b];
    const [watchV, watchF] = [await watch(v), await watch(fr)];
    expect((await v3(f, v, true)).statusCode).toBe(200);
    expect((await v3(f, fr, true)).statusCode).toBe(200); // mutual: F's own reply shows it, so F's reply_seen is current
    await app.notice.drain();
    await until(() => mutualPushes(v) === 1);
    expect(await stamps(f)).toEqual(["1", "1"]);
    expect(await notice(f)).toEqual({ announced_a: "1", announced_b: "1" });
    expect(watchV.mutualHints()).toHaveLength(1);
    expect(mutualPushes(fr)).toBe(0);

    app.notice.pause();
    expect((await v3(f, fr, false)).statusCode).toBe(200);
    expect((await v3(f, fr, true)).statusCode).toBe(200);
    expect(await notice(f)).toEqual({ announced_a: "1", announced_b: "1" }); // no request touched the shared row
    app.notice.resume();
    await app.notice.drain();
    await until(() => mutualPushes(v) === 2);
    expect(await notice(f)).toEqual({ announced_a: "1", announced_b: "3" });
    expect(watchV.mutualHints()).toHaveLength(2);
    expect(mutualPushes(fr)).toBe(0);
    expect(watchF.mutualHints()).toHaveLength(2); // F's own v3 echoes of its two ONs only: the job sent F no hint
    await app.notice.drain();
    expect(mutualPushes(v)).toBe(2); // a further job for the same pair repeats nothing
  });

  it("fall: a revoke emits no hint and no push, and writes nothing visible", async () => {
    const f = await friends();
    const [v, fr] = [f.a, f.b];
    expect((await v3(f, v, true)).statusCode).toBe(200);
    expect((await v3(f, fr, true)).statusCode).toBe(200);
    await app.notice.drain();
    await until(() => mutualPushes(v) === 1);
    const watchV = await watch(v);
    expect((await v3(f, fr, false)).statusCode).toBe(200);
    await app.notice.drain();
    expect(watchV.frames).toEqual([]);
    expect(mutualPushes(v)).toBe(1);
    expect(await notice(f)).toEqual({ announced_a: "1", announced_b: "1" });
  });

  it("legacy ON keeps its in-request rise, writes the stamps and announced, and the job does not repeat it", async () => {
    const f = await friends();
    const [v, fr] = [f.a, f.b];
    expect((await legacy(f, v, true)).statusCode).toBe(200);
    expect((await legacy(f, fr, true)).statusCode).toBe(200);
    await until(() => mutualPushes(v) === 1);
    await app.notice.drain();
    expect(await stamps(f)).toEqual(["1", "1"]);
    expect(await notice(f)).toEqual({ announced_a: "1", announced_b: "1" });
    expect(mutualPushes(v)).toBe(1);
    expect(mutualPushes(fr)).toBe(0);
    expect((await legacy(f, fr, true)).statusCode).toBe(200); // a no-op ON is not a toggle: the stamp pair does not move
    await app.notice.drain();
    expect(await stamps(f)).toEqual(["1", "1"]);
  });

  it("a v3 write that returns mutual records reply_seen on its own owner row and no other write does", async () => {
    const f = await friends();
    expect((await v3(f, f.a, true)).statusCode).toBe(200);
    const seen = async () => (await suite.pool.query<{ account_id: string; a: string | null; b: string | null }>(
      "SELECT account_id, reply_seen_a::text AS a, reply_seen_b::text AS b FROM consent_owners WHERE friendship_id = $1 ORDER BY account_id", [f.id])).rows;
    expect(await seen()).toEqual([{ account_id: f.a.accountId, a: null, b: null }, { account_id: f.b.accountId, a: null, b: null }]);
    expect((await v3(f, f.b, true)).statusCode).toBe(200);
    expect(await seen()).toEqual([{ account_id: f.a.accountId, a: null, b: null }, { account_id: f.b.accountId, a: "1", b: "1" }]);
  });

  it("coalesces: enqueues of one pair while it runs re-run it once, and at most two pairs run at once", async () => {
    const pairs = await Promise.all([friends(), friends(), friends()]);
    app.notice.pause();
    for (const f of pairs) {
      await legacy(f, f.a, true);
      for (let i = 0; i < 3; i++) app.notice.enqueue(f.id);
    }
    expect(app.notice.state()).toEqual({ pending: 3, running: 0, dirty: 0 });
    app.notice.resume();
    expect(app.notice.state().running).toBeLessThanOrEqual(2);
    await app.notice.drain();
    expect(app.notice.state()).toEqual({ pending: 0, running: 0, dirty: 0 });
  });

  it("the sweep finds a mutual pair whose stamp pair differs from announced, and a suspended pair is not re-found", async () => {
    const f = await friends();
    await suite.pool.query("INSERT INTO consents VALUES ($1, $2), ($1, $3)", [f.id, f.a.accountId, f.b.accountId]);
    await suite.pool.query("UPDATE consent_owners SET write_stamp = 1 WHERE friendship_id = $1", [f.id]);
    expect(await app.notice.sweep()).toContain(f.id);
    await app.notice.drain();
    await until(() => mutualPushes(f.a) === 1 && mutualPushes(f.b) === 1); // neither side had seen it: both get the hint
    expect(await notice(f)).toEqual({ announced_a: "1", announced_b: "1" });
    expect(await app.notice.sweep()).not.toContain(f.id);
    await suite.pool.query("UPDATE consent_owners SET write_stamp = 2 WHERE friendship_id = $1", [f.id]);
    await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [f.b.accountId]);
    expect(await app.notice.sweep()).not.toContain(f.id);
  });

  it("the era barrier clears announced and reply_seen with the stamps", async () => {
    const f = await friends();
    expect((await legacy(f, f.a, true)).statusCode).toBe(200);
    expect((await legacy(f, f.b, true)).statusCode).toBe(200);
    expect((await v3(f, f.b, false)).statusCode).toBe(200);
    expect((await v3(f, f.b, true)).statusCode).toBe(200); // sets reply_seen on b's row
    expect((await notice(f)).announced_a).not.toBe("0");
    await suite.pool.query("UPDATE consent_era SET era = 1");
    await enforceEraBarrier(suite.pool, 2);
    expect(await notice(f)).toEqual({ announced_a: "0", announced_b: "0" });
    expect((await suite.pool.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND (reply_seen_a IS NOT NULL OR reply_seen_b IS NOT NULL)", [f.id])).rowCount).toBe(0);
    await suite.pool.query("UPDATE consent_era SET era = 1");
  });
});
