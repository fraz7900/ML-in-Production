// Probe for the legacy mutual-rise authorizer (consent/routes.ts:205) against a friend's v3 OFF on v1, v2 and v3 sockets.
// Real Postgres and WebSockets (requires compose; YAARIAN_DB_TESTS=0 skips).
import { randomUUID } from "node:crypto";

import { newOpaqueId, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import * as database from "./db.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (what: string, condition: () => boolean | Promise<boolean>, ms = 8_000) => {
  for (const start = Date.now(); !await condition(); await new Promise(resolve => setTimeout(resolve, 10))) {
    if (Date.now() - start > ms) throw new Error(`timed out: ${what}`);
  }
};

type Protocol = "yaarian.v1" | "yaarian.v2" | "yaarian.v3";
type PausePoint = "after-pair-facts" | "after-mint-facts";
interface Frame {
  v: number;
  type: string;
  state?: { mine: boolean; mutual: boolean };
  offer?: { mine: boolean; mutual: boolean };
}

describe.skipIf(skipDbTests)("legacy rise path (consent/routes.ts:205) vs friend v3 OFF", { timeout: 60_000 }, () => {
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
    installId: randomUUID(), handle: `lrp_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } })).json());
  const v3Put = (id: string, who: RegisterResponse, enabled: boolean, writer: string, writeSeq: number) => app.inject({
    method: "PUT", url: `/v3/friendships/${id}/call-consent`,
    headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { friendshipId: id, enabled, writer, op: randomUUID(), writeSeq, base: 0, era: 1 },
  });
  const legacyPut = (id: string, who: RegisterResponse, enabled: boolean) => app.inject({
    method: "PUT", url: `/v2/friendships/${id}/call-consent`,
    headers: { authorization: `Bearer ${who.sessionToken}` },
    payload: { friendshipId: id, enabled },
  });
  const isOn = async (id: string, who: RegisterResponse) => (await suite.pool.query(
    "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rowCount === 1;

  async function probe(protocol: Protocol, pauseAt: PausePoint) {
    const [v, f] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, v.accountId, f.accountId]);
    const writers = new Map([[v, randomUUID()], [f, randomUUID()]]);
    expect((await v3Put(id, v, true, writers.get(v)!, 1)).statusCode).toBe(200);
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [protocol, v.sessionToken]);
    sockets.push(socket);
    const frames: Frame[] = [];
    socket.addEventListener("message", event => frames.push(JSON.parse(String(event.data)) as Frame));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });

    const original = database.one;
    let armed = false;
    let paused = false;
    let release!: () => void;
    const resume = new Promise<void>(resolve => { release = resolve; });
    const hook = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await original(db, sql, args);
      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) armed = true;
      else if (armed && !paused && pauseAt === "after-pair-facts" && sql.includes("n.announced_a::text") && args?.[0] === id) {
        paused = true;
        await resume;
      } else if (armed && !paused && pauseAt === "after-mint-facts" && sql.includes("SELECT own_version::text") && !sql.includes("FOR UPDATE") && args?.[0] === id) {
        paused = true;
        await resume;
      }
      return row as never;
    });
    const pending: Array<Promise<unknown>> = [];
    app.notice.pause();
    try {
      // Legacy ON by friend produces the mutual-rise event authorized by consent/routes.ts:205.
      expect((await legacyPut(id, f, true)).statusCode).toBe(200);
      await until(`pause reached (${protocol} @ ${pauseAt})`, () => paused);
      const before = frames.filter(frame => frame.type === "consent.updated").length;
      pending.push(v3Put(id, f, false, writers.get(f)!, 1));
      await until("friend v3 OFF committed", async () => !await isOn(id, f));
      expect(paused).toBe(true);
      release();
      const minute = 1 + (++counter % 1000);
      expect((await app.inject({ method: "PUT", url: "/v1/me/call-settings",
        headers: { authorization: `Bearer ${v.sessionToken}` },
        payload: { receiveCalls: false, quietHours: { startUtcMinute: minute, endUtcMinute: 1439 } } })).statusCode).toBe(200);
      await until("fence event", () => frames.some(frame => frame.type === "call_settings.updated" && JSON.stringify(frame).includes(`"startUtcMinute":${minute}`)));
      const fenceIdx = frames.findIndex(frame => frame.type === "call_settings.updated" && JSON.stringify(frame).includes(`"startUtcMinute":${minute}`));
      const rises = frames.slice(0, fenceIdx).filter(frame => frame.type === "consent.updated").slice(before).map(frame => {
        const body = frame.offer ?? frame.state!;
        return { mine: body.mine, mutual: body.mutual };
      });
      for (const p of pending) expect(((await p) as { statusCode: number }).statusCode).toBe(200);
      return rises;
    } finally {
      release();
      hook.mockRestore();
      app.notice.resume();
      await app.notice.drain();
      await Promise.allSettled(pending);
    }
  }

  it("v1 after pairFacts verdict: friend v3 OFF sends mutual=true (post-verdict, no mutual=false)", async () => {
    expect(await probe("yaarian.v1", "after-pair-facts")).toEqual([{ mine: true, mutual: true }]);
  });
  it("v2 after pairFacts verdict: friend v3 OFF sends mutual=true (post-verdict, no mutual=false)", async () => {
    expect(await probe("yaarian.v2", "after-pair-facts")).toEqual([{ mine: true, mutual: true }]);
  });
  it("v3 after pairFacts verdict: friend v3 OFF never sends mutual=false", async () => {
    expect((await probe("yaarian.v3", "after-pair-facts")).filter(frame => !frame.mutual)).toEqual([]);
  });
  it("v3 between mintFacts and pairFacts verdict: friend v3 OFF drops the rise", async () => {
    expect(await probe("yaarian.v3", "after-mint-facts")).toEqual([]);
  });
});
