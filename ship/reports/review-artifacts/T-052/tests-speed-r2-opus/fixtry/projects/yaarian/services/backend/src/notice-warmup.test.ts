// T-029 S2b-3 round 1, F-T-029-1541 (D-210, Option B): the rise needs the persisted warm edge. A pair that is computed-warm but whose
// `warmed_up_at` is still NULL gets no rise and `announced` does not move; every save of the edge (`warmUp`: chat, v1/v2 GET and PUT,
// the 1 s maintenance loop) queues the warm event first and the notice job after it, so the rise always follows the warm event; the
// 60 s sweep recovers a save whose queue call was lost, and never returns an unsaved pair.
import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (condition: () => boolean | Promise<boolean>, ms = 8_000) => {
  for (const start = Date.now(); !await condition(); await new Promise<void>(resolve => setTimeout(resolve, 20))) {
    if (Date.now() - start > ms) throw new Error("timed out");
  }
};

describe.skipIf(skipDbTests)("T-029 S2b-3 rise needs the saved warm edge (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let counter = 0;
  const pushes: Array<{ account: string; kind: string }> = [];
  const apps: Array<ReturnType<typeof buildApp>> = [];
  const build = async (maintenance: boolean) => {
    const app = buildApp({ ...suite, maintenance, config: { ...suite.config, CONSENT_V3_ENABLED: true }, push: {
      standard: async (account, payload) => { pushes.push({ account, kind: payload.kind }); },
      voip: async () => undefined,
    } });
    apps.push(app);
    return { app, port: await startServer(app, 0) };
  };
  let plain: Awaited<ReturnType<typeof build>>;
  beforeAll(async () => {
    suite = await isolatedDatabase();
    plain = await build(false);
  }, 20_000);
  afterAll(async () => {
    for (const app of apps) { for (const socket of app.websocketServer.clients) socket.terminate(); await app.close(); }
    await suite?.close();
  }, 15_000);

  const send = (h: typeof plain, method: "GET" | "PUT" | "POST", url: string, who: RegisterResponse, payload?: object) =>
    h.app.inject({ method, url, headers: { authorization: `Bearer ${who.sessionToken}` }, ...(payload && { payload }) });
  async function user(h: typeof plain) {
    const response = await h.app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `warmn_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }
  // A pair that is computed-warm by the age path (25 h, one message each) whose edge is NOT saved.
  async function unsavedPair(h: typeof plain) {
    const [a, b] = (await Promise.all([user(h), user(h)])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now() - interval '25 hours', NULL)",
      [id, a!.accountId, b!.accountId]);
    for (const sender of [a!, b!]) await suite.pool.query(
      "INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'hi', now())", [newOpaqueId("msg"), id, sender.accountId]);
    return { id, a: a!, b: b!, writers: new Map<string, { writer: string; seq: number }>() };
  }
  type Pair = Awaited<ReturnType<typeof unsavedPair>>;
  const v3 = (h: typeof plain, f: Pair, who: RegisterResponse, enabled: boolean) => {
    const entry = f.writers.get(who.accountId) ?? { writer: randomUUID(), seq: 0 };
    f.writers.set(who.accountId, entry);
    return send(h, "PUT", `/v3/friendships/${f.id}/call-consent`, who,
      { friendshipId: f.id, enabled, writer: entry.writer, op: randomUUID(), writeSeq: ++entry.seq, base: 0, era: 1 });
  };
  async function watch(h: typeof plain, who: RegisterResponse) {
    const socket = new WebSocket(`ws://127.0.0.1:${h.port}/v1/events`, ["yaarian.v1", who.sessionToken]);
    const frames: Array<Record<string, unknown>> = [];
    socket.addEventListener("message", event => { frames.push(JSON.parse(String(event.data)) as Record<string, unknown>); });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    // The mutual flags of the consent states this socket has been sent, in order.
    return { mutualFlags: () => frames.filter(frame => frame.type === "consent.updated").map(frame => (frame.state as { mutual: boolean }).mutual) };
  }
  const announced = async (f: Pair) => (await suite.pool.query<{ announced_a: string; announced_b: string }>(
    "SELECT announced_a::text, announced_b::text FROM pair_notice WHERE friendship_id = $1", [f.id])).rows[0]!;
  const stamps = async (f: Pair) => (await suite.pool.query<{ write_stamp: string }>(
    `SELECT o.write_stamp::text FROM consent_owners o JOIN friendships fr ON fr.id = o.friendship_id
     WHERE o.friendship_id = $1 ORDER BY (o.account_id = fr.account_a) DESC`, [f.id])).rows.map(row => row.write_stamp);
  const edgeSaved = async (f: Pair) => (await suite.pool.query("SELECT 1 FROM friendships WHERE id = $1 AND warmed_up_at IS NOT NULL", [f.id])).rowCount === 1;
  const mutualPushes = (who: RegisterResponse) => pushes.filter(push => push.account === who.accountId && push.kind === "consent.mutual").length;

  async function bothOn(h: typeof plain, f: Pair) {
    for (const who of [f.a, f.b]) expect((await v3(h, f, who, true)).statusCode).toBe(200);
    await h.app.notice.drain();
  }

  it("gate: no rise and no announced write for an unsaved edge, and the sweep does not return the pair", async () => {
    const f = await unsavedPair(plain);
    const viewer = await watch(plain, f.a);
    await bothOn(plain, f);
    expect(await edgeSaved(f)).toBe(false);
    expect(viewer.mutualFlags()).toEqual([]);
    expect(mutualPushes(f.a)).toBe(0);
    expect(await announced(f)).toEqual({ announced_a: "0", announced_b: "0" });
    expect(await plain.app.notice.sweep()).not.toContain(f.id);
  });

  // Every save path: the warm event is sent first, then the job runs and the rise follows it. No sweep is run.
  it.each<[string, (f: Pair) => Promise<unknown>]>([
    ["v2 GET", f => send(plain, "GET", `/v2/friendships/${f.id}/call-consent`, f.a)],
    ["v1 GET", f => send(plain, "GET", `/v1/friendships/${f.id}/call-consent`, f.a)],
    ["a chat message (warmUp after commit)", f => send(plain, "POST", `/v1/friendships/${f.id}/messages`, f.a, { friendshipId: f.id, text: "hi" })],
  ])("save path %s: the job is queued by the save, the warm event comes first, one rise per side that did not see it", async (_name, save) => {
    const f = await unsavedPair(plain);
    const viewer = await watch(plain, f.a);
    await bothOn(plain, f);
    await save(f);
    await until(async () => (await edgeSaved(f)) && mutualPushes(f.a) === 1);
    await plain.app.notice.drain();
    expect(viewer.mutualFlags()).toEqual([false, true]); // warm event (mutual:false), then the rise
    expect(await announced(f)).toEqual({ announced_a: (await stamps(f))[0], announced_b: (await stamps(f))[1] });
    expect(mutualPushes(f.a)).toBe(1);
    expect(mutualPushes(f.b)).toBe(0); // B's own write already showed it mutual
  });

  // The loop runs only in this test's own app, built after the pair is mutual, so it cannot save the edges of the other tests' pairs.
  it("save path: the 1 s maintenance loop (age path) saves the edge, queues the job, and the rise follows the warm event", async () => {
    const f = await unsavedPair(plain);
    await bothOn(plain, f);
    expect(await edgeSaved(f)).toBe(false);
    const looping = await build(true);
    try {
      const viewer = await watch(looping, f.a);
      await until(() => mutualPushes(f.a) === 1, 12_000);
      await looping.app.notice.drain();
      expect(await edgeSaved(f)).toBe(true);
      expect(viewer.mutualFlags()).toEqual([false, true]);
      expect(await announced(f)).toEqual({ announced_a: (await stamps(f))[0], announced_b: (await stamps(f))[1] });
      expect(mutualPushes(f.b)).toBe(0);
    } finally {
      // Closed here: its loop would otherwise save the unsaved edges of the later tests' pairs.
      for (const socket of looping.app.websocketServer.clients) socket.terminate();
      await looping.app.close();
      apps.splice(apps.indexOf(looping.app), 1);
    }
  });

  it("a save whose queue call was lost is recovered by the sweep, and the rise is sent", async () => {
    const f = await unsavedPair(plain);
    const viewer = await watch(plain, f.a);
    await bothOn(plain, f);
    await suite.pool.query("UPDATE friendships SET warmed_up_at = now() WHERE id = $1", [f.id]); // saved, nobody queued the job
    expect(await plain.app.notice.sweep()).toContain(f.id);
    await plain.app.notice.drain();
    await until(() => mutualPushes(f.a) === 1);
    expect(viewer.mutualFlags()).toEqual([true]);
    expect(await announced(f)).toEqual({ announced_a: (await stamps(f))[0], announced_b: (await stamps(f))[1] });
  });

  it("legacy ON on an unsaved pair: one in-request rise after the warm event, and the job queued by the save repeats nothing", async () => {
    const f = await unsavedPair(plain);
    const viewer = await watch(plain, f.a);
    for (const who of [f.a, f.b]) {
      expect((await send(plain, "PUT", `/v1/friendships/${f.id}/call-consent`, who, { friendshipId: f.id, enabled: true })).statusCode).toBe(200);
    }
    await until(() => mutualPushes(f.a) === 1);
    await plain.app.notice.drain();
    expect(await edgeSaved(f)).toBe(true);
    expect(viewer.mutualFlags().filter(Boolean)).toHaveLength(1);
    expect(viewer.mutualFlags().indexOf(true)).toBeGreaterThan(viewer.mutualFlags().indexOf(false)); // the warm event came first
    expect(mutualPushes(f.a)).toBe(1);
    expect(mutualPushes(f.b)).toBe(0);
    expect(await announced(f)).toEqual({ announced_a: "1", announced_b: "1" });
  });
});
