// F-T-030-1921 schedule matrix (event-driven, real Postgres and WebSockets; requires compose; YAARIAN_DB_TESTS=0 skips).
// Tests each competing v3 write committing at:
//   (a) before mintFacts (paused after the session row FOR SHARE),
//   (b) between mintFacts and the producer's authorize verdict (paused after mintFacts),
//   (c) after the producer's authorize verdict (paused after readNotice / checkedFriendship).
// Every pause asserts that it was actually reached. Uses a call_settings.updated fence event (sent before any v3 PUT echo
// finishes its t+2 s W5 release) to prove whether the dispatched consent.updated frame was sent or dropped.
import { randomUUID } from "node:crypto";

import { newOpaqueId, OrderedConsentReply, RegisterResponse, ServerEventV3 } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { openReceipt } from "./consent/receipts.js";
import * as database from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (what: string, condition: () => boolean | Promise<boolean>, ms = 8_000) => {
  for (const start = Date.now(); !await condition(); await new Promise(resolve => setTimeout(resolve, 10))) {
    if (Date.now() - start > ms) throw new Error(`timed out: ${what}`);
  }
};

type Point = "before-facts" | "between" | "after-verdict";
type RiseChange = "friend-off" | "viewer-off" | "confirm" | "friend-off-on";
interface RawFrame { v: number; type: string; offer?: { mine: boolean; mutual: boolean; warmedUp: boolean; ownVersion: number; receipt: string } }

describe.skipIf(skipDbTests)("F-T-030-1921 v3 dispatch schedule matrix", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  const sockets: WebSocket[] = [];
  beforeAll(async () => {
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
    port = await startServer(app, 0);
  }, 20_000);
  afterAll(async () => {
    vi.restoreAllMocks();
    for (const socket of sockets) socket.close();
    for (const client of app?.websocketServer.clients ?? []) client.terminate();
    await app?.close();
    await suite?.close();
  }, 20_000);

  const user = async () => RegisterResponse.parse((await app.inject({ method: "POST", url: "/v1/accounts", payload: {
    installId: randomUUID(), handle: `ds_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());
  const v3Put = (id: string, who: RegisterResponse, enabled: boolean, writer: string, writeSeq: number) => app.inject({
    method: "PUT", url: `/v3/friendships/${id}/call-consent`,
    headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { friendshipId: id, enabled, writer, op: randomUUID(), writeSeq, base: 0, era: 1 },
  });
  const v3Get = (id: string, who: RegisterResponse) => app.inject({
    method: "GET", url: `/v3/friendships/${id}/call-consent`,
    headers: { authorization: `Bearer ${who.sessionToken}`, "consent-writer": randomUUID() },
  });
  const v3Confirm = (id: string, who: RegisterResponse, receipt: string) => app.inject({
    method: "POST", url: `/v3/friendships/${id}/call-consent/confirm`,
    headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { receipt },
  });
  const isOn = async (id: string, who: RegisterResponse) => (await suite.pool.query(
    "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rowCount === 1;
  const generationOf = async (id: string, who: RegisterResponse) => (await suite.pool.query<{ g: string }>(
    "SELECT generation::text AS g FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rows[0]!.g;

  async function pair(viewerOn: boolean, friendOn: boolean) {
    const [v, f] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, v.accountId, f.accountId]);
    const writers = new Map([[v, randomUUID()], [f, randomUUID()]]);
    if (viewerOn) expect((await v3Put(id, v, true, writers.get(v)!, 1)).statusCode).toBe(200);
    if (friendOn) expect((await v3Put(id, f, true, writers.get(f)!, 1)).statusCode).toBe(200);
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v3", v.sessionToken]);
    sockets.push(socket);
    const frames: RawFrame[] = [];
    socket.addEventListener("message", event => frames.push(JSON.parse(String(event.data)) as RawFrame));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    return { id, v, f, writers, frames };
  }

  async function fenceFrames(v: RegisterResponse, frames: RawFrame[], beforeCount: number) {
    const minute = 1 + (++counter % 1000);
    expect((await app.inject({ method: "PUT", url: "/v1/me/call-settings",
      headers: { authorization: `Bearer ${v.sessionToken}` },
      payload: { receiveCalls: false, quietHours: { startUtcMinute: minute, endUtcMinute: 1439 } } })).statusCode).toBe(200);
    await until("fence event", () => frames.some(frame => frame.type === "call_settings.updated" && JSON.stringify(frame).includes(`"startUtcMinute":${minute}`)));
    const fenceIdx = frames.findIndex(frame => frame.type === "call_settings.updated" && JSON.stringify(frame).includes(`"startUtcMinute":${minute}`));
    return frames.slice(0, fenceIdx).filter(frame => frame.type === "consent.updated").slice(beforeCount);
  }

  async function runRise(change: RiseChange, point: Point) {
    const { id, v, f, writers, frames } = await pair(true, false);
    const original = database.one;
    let armed = false;
    let paused = false;
    let release!: () => void;
    const resume = new Promise<void>(resolve => { release = resolve; });
    const hook = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await original(db, sql, args);
      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) {
        armed = true;
        if (point === "before-facts" && !paused) { paused = true; await resume; }
      } else if (armed && !paused && point === "between" && sql.includes("SELECT own_version::text") && !sql.includes("FOR UPDATE") && args?.[0] === id) {
        paused = true;
        await resume;
      } else if (armed && !paused && point === "after-verdict" && sql.includes("n.announced_a::text") && args?.[0] === id) {
        paused = true;
        await resume;
      }
      return row as never;
    });
    const pending: Array<Promise<unknown>> = [];
    try {
      // Trigger the notice job's rise (viewer is already ON, friend turns v3 ON).
      expect((await v3Put(id, f, true, writers.get(f)!, 1)).statusCode).toBe(200);
      await until(`pause reached (${change} @ ${point})`, () => paused);
      const pausedAt = Date.now();
      const before = frames.filter(frame => frame.type === "consent.updated").length;

      if (change === "friend-off") {
        pending.push(v3Put(id, f, false, writers.get(f)!, 2));
        await until("friend OFF committed", async () => !await isOn(id, f));
      } else if (change === "viewer-off") {
        pending.push(v3Put(id, v, false, writers.get(v)!, 2));
        await until("viewer OFF committed", async () => !await isOn(id, v));
      } else if (change === "confirm") {
        // Read an offer while paused, then confirm it so generation moves 0 -> 1 before resuming the dispatcher.
        const offerReply = v3Get(id, v);
        pending.push(offerReply);
        const { offer } = OrderedConsentReply.parse((await offerReply).json());
        const confirmReply = v3Confirm(id, v, offer.receipt);
        pending.push(confirmReply);
        await until("confirm committed", async () => await generationOf(id, v) === "1");
        console.log("PAUSED_MS", Date.now() - pausedAt); await new Promise(resolve => setTimeout(resolve, 1_000));
      } else if (change === "friend-off-on") {
        pending.push(v3Put(id, f, false, writers.get(f)!, 2));
        await until("friend OFF committed", async () => !await isOn(id, f));
        pending.push(v3Put(id, f, true, writers.get(f)!, 3));
        await until("friend ON committed", async () => await isOn(id, f));
      }

      expect(paused).toBe(true);
      release();
      const sent = await fenceFrames(v, frames, before);
      for (const p of pending) expect(((await p) as { statusCode: number }).statusCode).toBe(200);
      return sent.map(raw => {
        const parsed = ServerEventV3.parse(raw);
        if (parsed.type !== "consent.updated") throw new Error("expected consent.updated");
        const opened = openReceipt(parsed.offer.receipt, v.accountId, id, 1)!;
        return {
          mine: parsed.offer.mine,
          mutual: parsed.offer.mutual,
          warmedUp: parsed.offer.warmedUp,
          ownVersion: parsed.offer.ownVersion,
          generation: opened.generation,
        };
      });
    } finally {
      release();
      hook.mockRestore();
      await Promise.allSettled(pending);
    }
  }

  async function runEchoFriendOn(point: Point) {
    const { id, v, f, writers, frames } = await pair(true, false);
    const original = database.one;
    let armed = false;
    let paused = false;
    let release!: () => void;
    const resume = new Promise<void>(resolve => { release = resolve; });
    const hook = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await original(db, sql, args);
      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) {
        armed = true;
        if (point === "before-facts" && !paused) { paused = true; await resume; }
      } else if (armed && !paused && point === "between" && sql.includes("SELECT own_version::text") && !sql.includes("FOR UPDATE") && args?.[0] === id) {
        paused = true;
        await resume;
      } else if (armed && !paused && point === "after-verdict" && sql.includes("EXISTS (SELECT 1 FROM blocks") && args?.[0] === id) {
        paused = true;
        await resume;
      }
      return row as never;
    });
    const pending: Array<Promise<unknown>> = [];
    app.notice.pause();
    try {
      // Legacy viewer echo (viewer already ON, friend OFF): authorize only checks keyedActiveFriendship.
      expect((await app.inject({ method: "PUT", url: `/v2/friendships/${id}/call-consent`,
        headers: { authorization: `Bearer ${v.sessionToken}` },
        payload: { friendshipId: id, enabled: true } })).statusCode).toBe(200);
      await until(`pause reached (echo friend-on @ ${point})`, () => paused);
      const before = frames.filter(frame => frame.type === "consent.updated").length;
      pending.push(v3Put(id, f, true, writers.get(f)!, 1));
      await until("friend ON committed", async () => await isOn(id, f));
      expect(paused).toBe(true);
      release();
      const sent = await fenceFrames(v, frames, before);
      for (const p of pending) expect(((await p) as { statusCode: number }).statusCode).toBe(200);
      return sent.map(raw => {
        const parsed = ServerEventV3.parse(raw);
        if (parsed.type !== "consent.updated") throw new Error("expected consent.updated");
        const opened = openReceipt(parsed.offer.receipt, v.accountId, id, 1)!;
        return {
          mine: parsed.offer.mine,
          mutual: parsed.offer.mutual,
          warmedUp: parsed.offer.warmedUp,
          ownVersion: parsed.offer.ownVersion,
          generation: opened.generation,
        };
      });
    } finally {
      release();
      hook.mockRestore();
      app.notice.resume();
      await app.notice.drain();
      await Promise.allSettled(pending);
    }
  }

  const rise = { mine: true, mutual: true, warmedUp: true, ownVersion: 1, generation: "0" };

  it("notice rise: friend's v3 OFF before facts -> dropped", async () => {
    expect(await runRise("friend-off", "before-facts")).toEqual([]);
  });
  it("notice rise: friend's v3 OFF between facts and verdict -> dropped", async () => {
    expect(await runRise("friend-off", "between")).toEqual([]);
  });
  it("notice rise: friend's v3 OFF after verdict -> sent mutual=true (same as main)", async () => {
    expect(await runRise("friend-off", "after-verdict")).toEqual([rise]);
  });

  it("notice rise: viewer's own v3 OFF before facts -> dropped", async () => {
    expect(await runRise("viewer-off", "before-facts")).toEqual([]);
  });
  it("notice rise: viewer's own v3 OFF between facts and verdict -> dropped", async () => {
    expect(await runRise("viewer-off", "between")).toEqual([]);
  });
  it("notice rise: viewer's own v3 OFF after verdict -> sent mutual=true (same as main)", async () => {
    expect(await runRise("viewer-off", "after-verdict")).toEqual([rise]);
  });

  it("notice rise: confirm before facts -> sent generation=1", async () => {
    expect(await runRise("confirm", "before-facts")).toEqual([{ ...rise, generation: "1" }]);
  });
  it("notice rise: confirm between facts and verdict -> sent generation=0", async () => {
    expect(await runRise("confirm", "between")).toEqual([rise]);
  });
  it("notice rise: confirm after verdict -> sent generation=0", async () => {
    expect(await runRise("confirm", "after-verdict")).toEqual([rise]);
  });

  it("notice rise: friend's v3 OFF then ON before facts -> dropped (stamp mismatch)", async () => {
    expect(await runRise("friend-off-on", "before-facts")).toEqual([]);
  });
  it("notice rise: friend's v3 OFF then ON between facts and verdict -> dropped (stamp mismatch)", async () => {
    expect(await runRise("friend-off-on", "between")).toEqual([]);
  });
  it("notice rise: friend's v3 OFF then ON after verdict -> sent mutual=true (same as main)", async () => {
    expect(await runRise("friend-off-on", "after-verdict")).toEqual([rise]);
  });

  it("legacy echo (non-rise): friend's v3 ON before facts -> sent mutual=true", async () => {
    expect(await runEchoFriendOn("before-facts")).toEqual([rise]);
  });
  it("legacy echo (non-rise): friend's v3 ON between facts and verdict -> sent mutual=false", async () => {
    expect(await runEchoFriendOn("between")).toEqual([{ ...rise, mutual: false }]);
  });
  it("legacy echo (non-rise): friend's v3 ON after verdict -> sent mutual=false", async () => {
    expect(await runEchoFriendOn("after-verdict")).toEqual([{ ...rise, mutual: false }]);
  });
});
