// F-T-030-1941: legacy mutual-rise authorizer (consent/routes.ts) and consent.mutual push eligibility check both sides'
// consent_owners.write_stamp in one statement with the toggles (same evidence as notice.ts). Event-driven, real Postgres
// and WebSockets (requires compose; YAARIAN_DB_TESTS=0 skips).
import { randomUUID } from "node:crypto";

import {
  newOpaqueId, OrderedConsentReply, RegisterResponse, ServerEvent, ServerEventV2, ServerEventV3,
} from "@yaarian/shared";
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { openReceipt } from "./consent/receipts.js";
import * as database from "./db.js";
import { Delivery, type Push } from "./delivery.js";
import { RateLimiter } from "./limits.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const until = async (what: string, condition: () => boolean | Promise<boolean>, ms = 8_000) => {
  for (const start = Date.now(); !await condition(); await new Promise(resolve => setTimeout(resolve, 5))) {
    if (Date.now() - start > ms) throw new Error(`timed out: ${what}`);
  }
};

type Protocol = "yaarian.v1" | "yaarian.v2" | "yaarian.v3";
type Timing = "queued" | "between" | "straddle";
type Change = "none" | "friend-off" | "viewer-off" | "friend-off-on" | "viewer-off-on" | "confirm";
type RawFrame = Record<string, unknown> & { type: string };
type DecodedFrame =
  | { protocol: "yaarian.v1"; mine: boolean; mutual: boolean; warmedUp: boolean }
  | { protocol: "yaarian.v2"; mine: boolean; mutual: boolean; warmedUp: boolean; receipt: string }
  | { protocol: "yaarian.v3"; mine: boolean; mutual: boolean; warmedUp: boolean; ownVersion: number; generation: string };

describe.skipIf(skipDbTests)("F-T-030-1941 legacy mutual-rise stamps", { timeout: 90_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  const sockets: WebSocket[] = [];
  const settling: Array<Promise<unknown>> = [];
  let onPush: ((account: string, kind: string, canSend: () => Promise<boolean>) => Promise<void>) | undefined;

  const push: Push = {
    async standard(account, payload, _signal, canSend) {
      if (onPush) await onPush(account, payload.kind, canSend);
      else await canSend();
    },
    async voip() {},
  };

  beforeAll(async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    suite = await isolatedDatabase();
    app = buildApp({ ...suite, push, config: { ...suite.config, CONSENT_V3_ENABLED: true } });
    port = await startServer(app, 0);
  }, 20_000);

  afterAll(async () => {
    vi.restoreAllMocks();
    await Promise.allSettled(settling);
    for (const socket of sockets) socket.close();
    for (const client of app?.websocketServer.clients ?? []) client.terminate();
    await app?.close();
    await suite?.close();
  }, 20_000);

  const user = async () => RegisterResponse.parse((await app.inject({
    method: "POST", url: "/v1/accounts",
    payload: {
      installId: randomUUID(), handle: `lr_${++counter}`, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    },
  })).json());

  const auth = (who: RegisterResponse) => ({ authorization: `Bearer ${who.sessionToken}` });
  const legacyPut = (id: string, who: RegisterResponse, enabled: boolean) => app.inject({
    method: "PUT", url: `/v2/friendships/${id}/call-consent`,
    headers: auth(who), payload: { friendshipId: id, enabled },
  });
  const v3Get = (id: string, who: RegisterResponse) => app.inject({
    method: "GET", url: `/v3/friendships/${id}/call-consent`,
    headers: { ...auth(who), "consent-writer": randomUUID() },
  });
  const v3Confirm = (id: string, who: RegisterResponse, receipt: string) => app.inject({
    method: "POST", url: `/v3/friendships/${id}/call-consent/confirm`,
    headers: auth(who), payload: { receipt },
  });
  const v2Confirm = (id: string, who: RegisterResponse, receipt: string) => app.inject({
    method: "POST", url: `/v2/friendships/${id}/call-consent/confirm`,
    headers: auth(who), payload: { receipt },
  });
  const isOn = async (id: string, who: RegisterResponse) => (await suite.pool.query(
    "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rowCount === 1;
  const generationOf = async (id: string, who: RegisterResponse) => (await suite.pool.query<{ g: string }>(
    "SELECT generation::text AS g FROM consent_owners WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rows[0]!.g;

  async function setup(protocol: Protocol, reverseOrder = false) {
    const users = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1)) as [RegisterResponse, RegisterResponse];
    const [a, b] = users;
    const [v, f] = reverseOrder ? [b, a] : [a, b];
    const id = newOpaqueId("fshp");
    await suite.pool.query("INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3, now(), now())",
      [id, a.accountId, b.accountId]);
    const seq = new Map([[v, 0], [f, 0]]);
    const writer = new Map([[v, randomUUID()], [f, randomUUID()]]);
    const v3Put = (who: RegisterResponse, enabled: boolean) => {
      const next = seq.get(who)! + 1;
      seq.set(who, next);
      const reply = app.inject({
        method: "PUT", url: `/v3/friendships/${id}/call-consent`,
        headers: auth(who),
        payload: { friendshipId: id, enabled, writer: writer.get(who)!, op: randomUUID(), writeSeq: next, base: 0, era: 1 },
      });
      settling.push(reply);
      return reply;
    };
    // Seed viewer ON with the same row state as a v3 ON (own_version = 1, write_stamp = 1) so no setup echo arrives on the socket.
    await suite.pool.query(
      "WITH own AS (UPDATE consent_owners SET own_version = own_version + 1, write_stamp = write_stamp + 1 WHERE friendship_id = $1 AND account_id = $2) INSERT INTO consents VALUES ($1, $2)",
      [id, v.accountId],
    );
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [protocol, v.sessionToken]);
    sockets.push(socket);
    const frames: RawFrame[] = [];
    socket.addEventListener("message", event => frames.push(JSON.parse(String(event.data)) as RawFrame));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    return { id, v, f, v3Put, frames };
  }

  function decode(protocol: Protocol, id: string, viewerId: string, raw: RawFrame): DecodedFrame {
    if (protocol === "yaarian.v1") {
      const parsed = ServerEvent.parse(raw);
      if (parsed.type !== "consent.updated") throw new Error("expected consent.updated");
      return { protocol, mine: parsed.state.mine, mutual: parsed.state.mutual, warmedUp: parsed.state.warmedUp };
    }
    if (protocol === "yaarian.v2") {
      const parsed = ServerEventV2.parse(raw);
      if (parsed.type !== "consent.updated") throw new Error("expected consent.updated");
      return { protocol, mine: parsed.offer.mine, mutual: parsed.offer.mutual, warmedUp: parsed.offer.warmedUp, receipt: parsed.offer.receipt };
    }
    const parsed = ServerEventV3.parse(raw);
    if (parsed.type !== "consent.updated") throw new Error("expected consent.updated");
    const opened = openReceipt(parsed.offer.receipt, viewerId, id, 1);
    if (!opened) throw new Error("invalid v3 receipt");
    return {
      protocol, mine: parsed.offer.mine, mutual: parsed.offer.mutual, warmedUp: parsed.offer.warmedUp,
      ownVersion: parsed.offer.ownVersion, generation: opened.generation,
    };
  }

  async function fenceFrames(v: RegisterResponse, f: RegisterResponse, id: string, frames: RawFrame[], beforeCount: number, useChatFence: boolean) {
    if (useChatFence) {
      // Viewer's own v3 PUTs hold the viewer's admission slots until t+2 s, so fence through the friend's chat message
      // (its own bucket, instant commit, same FIFO delivery queue for the viewer).
      const text = `fence_${++counter}`;
      expect((await app.inject({
        method: "POST", url: `/v1/friendships/${id}/messages`,
        headers: auth(f), payload: { friendshipId: id, text },
      })).statusCode).toBe(201);
      await until("fence event", () => frames.some(frame => frame.type === "chat.message" && JSON.stringify(frame).includes(text)));
      const fenceIdx = frames.findIndex(frame => frame.type === "chat.message" && JSON.stringify(frame).includes(text));
      return frames.slice(0, fenceIdx).filter(frame => frame.type === "consent.updated").slice(beforeCount);
    }
    const minute = 1 + (++counter % 1000);
    expect((await app.inject({
      method: "PUT", url: "/v1/me/call-settings",
      headers: auth(v),
      payload: { receiveCalls: false, quietHours: { startUtcMinute: minute, endUtcMinute: 1439 } },
    })).statusCode).toBe(200);
    await until("fence event", () => frames.some(frame => frame.type === "call_settings.updated" && JSON.stringify(frame).includes(`"startUtcMinute":${minute}`)));
    const fenceIdx = frames.findIndex(frame => frame.type === "call_settings.updated" && JSON.stringify(frame).includes(`"startUtcMinute":${minute}`));
    return frames.slice(0, fenceIdx).filter(frame => frame.type === "consent.updated").slice(beforeCount);
  }

  const gate = () => {
    let open!: () => void;
    const wait = new Promise<void>(resolve => { open = resolve; });
    return { open, wait, reached: false };
  };

  async function runScenario(protocol: Protocol, timing: Timing, change: Change, reverseOrder = false) {
    const { id, v, f, v3Put, frames } = await setup(protocol, reverseOrder);
    let receipt = "";
    if (change === "confirm") {
      const reply = v3Get(id, v);
      settling.push(reply);
      receipt = OrderedConsentReply.parse((await reply).json()).offer.receipt;
    }

    const first = gate();
    const second = gate();
    const originalOne = database.one;
    const originalEvent = Delivery.prototype.event;
    const hookOne = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await originalOne(db, sql, args);
      if (timing !== "queued" && args?.[0] === id && sql.includes("SELECT own_version::text") && !sql.includes("FOR UPDATE")) {
        const active = timing === "between" ? first : second;
        if (!active.reached && (timing === "between" || first.reached)) {
          active.reached = true;
          await active.wait;
        }
      }
      return row as never;
    });
    const hookEvent = vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
      if ((timing === "queued" || timing === "straddle") && args[0].includes(v.accountId) && args[1].type === "consent.updated") {
        if (!first.reached) {
          first.reached = true;
          await first.wait;
        }
      }
      return originalEvent.apply(this, args);
    });

    const pending: Array<Promise<{ statusCode: number }>> = [];
    app.notice.pause();
    try {
      expect((await legacyPut(id, f, true)).statusCode).toBe(200);
      await until(`reached first pause (${protocol} ${timing} ${change})`, () => first.reached);
      const before = frames.filter(frame => frame.type === "consent.updated").length;
      const who = change.startsWith("friend") ? f : v;

      if (change === "confirm") {
        const confirmed = v3Confirm(id, v, receipt);
        pending.push(confirmed);
        settling.push(confirmed);
        await until("confirm committed", async () => await generationOf(id, v) === "1");
      } else if (change === "friend-off" || change === "viewer-off") {
        pending.push(v3Put(who, false));
        await until("single OFF committed", async () => !await isOn(id, who));
      } else if (change === "friend-off-on" || change === "viewer-off-on") {
        pending.push(v3Put(who, false));
        await until("OFF committed", async () => !await isOn(id, who));
        if (timing === "straddle") {
          first.open();
          await until(`reached post-facts pause (${protocol} ${timing} ${change})`, () => second.reached);
        }
        pending.push(v3Put(who, true));
        await until("ON committed", () => isOn(id, who));
      }

      expect(first.reached).toBe(true);
      if (timing === "straddle") expect(second.reached).toBe(true);
      first.open();
      second.open();
      const rawSent = await fenceFrames(v, f, id, frames, before, change.startsWith("viewer"));
      for (const reply of pending) expect((await reply).statusCode).toBe(200);
      return { sent: rawSent.map(raw => decode(protocol, id, v.accountId, raw)), id, v, f };
    } finally {
      first.open();
      second.open();
      hookOne.mockRestore();
      hookEvent.mockRestore();
      app.notice.resume();
      await app.notice.drain();
    }
  }

  for (const protocol of ["yaarian.v1", "yaarian.v2", "yaarian.v3"] as const) {
    for (const change of ["friend-off-on", "viewer-off-on"] as const) {
      it(`${protocol} queued: ${change} through v3 drops the legacy rise`, async () => {
        const { sent } = await runScenario(protocol, "queued", change);
        expect(sent).toEqual([]);
      });
    }
    for (const change of ["friend-off", "viewer-off"] as const) {
      it(`${protocol} queued: single ${change} through v3 drops the legacy rise`, async () => {
        const { sent } = await runScenario(protocol, "queued", change);
        expect(sent).toEqual([]);
      });
    }
    it(`${protocol} control: nothing changed sends the legacy rise with mutual=true`, async () => {
      const { sent } = await runScenario(protocol, "queued", "none");
      expect(sent).toHaveLength(1);
      if (protocol === "yaarian.v1") expect(sent[0]).toEqual({ protocol, mine: true, mutual: true, warmedUp: true });
      else if (protocol === "yaarian.v2") expect(sent[0]).toMatchObject({ protocol, mine: true, mutual: true, warmedUp: true });
      else expect(sent[0]).toEqual({ protocol, mine: true, mutual: true, warmedUp: true, ownVersion: 1, generation: "0" });
    });
    it(`${protocol} queued: confirm in between does NOT drop the legacy rise`, async () => {
      const { sent, id, v } = await runScenario(protocol, "queued", "confirm");
      expect(sent).toHaveLength(1);
      if (protocol === "yaarian.v1") expect(sent[0]).toEqual({ protocol, mine: true, mutual: true, warmedUp: true });
      else if (protocol === "yaarian.v2") {
        expect(sent[0]).toMatchObject({ protocol, mine: true, mutual: true, warmedUp: true });
        const receipt = (sent[0] as Extract<DecodedFrame, { protocol: "yaarian.v2" }>).receipt;
        expect((await v2Confirm(id, v, receipt)).statusCode).toBe(200);
      } else expect(sent[0]).toEqual({ protocol, mine: true, mutual: true, warmedUp: true, ownVersion: 1, generation: "1" });
    });
  }

  it("reversed account ordering (viewer=b, friend=a): friend OFF-ON and viewer OFF-ON both drop the rise", async () => {
    expect((await runScenario("yaarian.v3", "queued", "friend-off-on", true)).sent).toEqual([]);
    expect((await runScenario("yaarian.v3", "queued", "viewer-off-on", true)).sent).toEqual([]);
  });

  // v3 straddle (F-T-030-1941 exact leak): OFF before mintFacts, ON between mintFacts and verdict.
  for (const change of ["friend-off-on", "viewer-off-on"] as const) {
    it(`yaarian.v3 straddle (OFF before facts, ON between facts and verdict): ${change} drops the rise`, async () => {
      const { sent } = await runScenario("yaarian.v3", "straddle", change);
      expect(sent).toEqual([]);
    });
  }
  // v3 between mintFacts and verdict (both OFF and OFF-ON, plus confirm).
  for (const change of ["friend-off-on", "viewer-off-on", "friend-off", "viewer-off"] as const) {
    it(`yaarian.v3 between facts and verdict: ${change} through v3 drops the rise`, async () => {
      const { sent } = await runScenario("yaarian.v3", "between", change);
      expect(sent).toEqual([]);
    });
  }
  it("yaarian.v3 between facts and verdict: confirm keeps generation=0 and does NOT drop the rise", async () => {
    const { sent } = await runScenario("yaarian.v3", "between", "confirm");
    expect(sent).toEqual([{ protocol: "yaarian.v3", mine: true, mutual: true, warmedUp: true, ownVersion: 1, generation: "0" }]);
  });

  // Single-statement stamp read inside the authorizer: catches any mutant that reads stamps in a separate statement
  // from the toggles (whether stamps-first or toggles-first).
  it("legacy rise authorizer reads both toggles and both stamps in one statement", async () => {
    const { id, v, f, v3Put, frames } = await setup("yaarian.v2");
    const originalOne = database.one;
    const originalQuery = pg.Client.prototype.query;
    const dispatcherClients = new WeakSet<object>();
    const authorizerClients = new WeakSet<object>();
    const sqlSeen: string[] = [];
    let paused = false;
    let interleaved = false;
    const pending: Array<Promise<{ statusCode: number }>> = [];
    const hookOne = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await originalOne(db, sql, args);
      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) dispatcherClients.add(Object.getPrototypeOf(db) as object);
      return row as never;
    });
    const hookQuery = vi.spyOn(pg.Client.prototype, "query").mockImplementation(async function (this: pg.Client, ...queryArgs: unknown[]) {
      const text = typeof queryArgs[0] === "string" ? queryArgs[0] : (queryArgs[0] as { text?: string })?.text ?? "";
      if (dispatcherClients.has(this) && !text.startsWith("SELECT set_config(") && !text.includes("FROM sessions")) {
        authorizerClients.add(this);
        sqlSeen.push(text);
        // A second statement inside the authorizer window lets a competing OFF-then-ON slip between the two reads.
        if (sqlSeen.length === 2 && !interleaved) {
          interleaved = true;
          paused = true;
          pending.push(v3Put(f, false));
          await until("interleaved OFF committed", async () => !await isOn(id, f));
          pending.push(v3Put(f, true));
          await until("interleaved ON committed", () => isOn(id, f));
        }
      } else if (authorizerClients.has(this) && text.includes("FROM sessions")) {
        dispatcherClients.delete(this);
      }
      return (originalQuery as (...args: unknown[]) => unknown).apply(this, queryArgs) as never;
    });

    app.notice.pause();
    try {
      expect((await legacyPut(id, f, true)).statusCode).toBe(200);
      const rawSent = await fenceFrames(v, f, id, frames, 0, false);
      for (const reply of pending) expect((await reply).statusCode).toBe(200);
      expect(sqlSeen).toHaveLength(1);
      expect(paused).toBe(false);
      expect(sqlSeen[0]).toMatch(/write_stamp/);
      expect(sqlSeen[0]).toMatch(/consents/);
      expect(rawSent.map(raw => decode("yaarian.v2", id, v.accountId, raw))).toMatchObject([
        { protocol: "yaarian.v2", mine: true, mutual: true, warmedUp: true },
      ]);
    } finally {
      hookQuery.mockRestore();
      hookOne.mockRestore();
      app.notice.resume();
      await app.notice.drain();
    }
  });

  // Push path (consent.mutual, friendshipPushEligible): same write_stamp check on legacy rise.
  for (const change of ["none", "friend-off-on", "viewer-off-on"] as const) {
    it(`push path (consent.mutual): ${change} through v3 ${change === "none" ? "allows" : "refuses"} send`, async () => {
      const { id, v, f, v3Put } = await setup("yaarian.v2");
      const results: boolean[] = [];
      let done = false;
      onPush = async (account, kind, canSend) => {
        if (account !== v.accountId || kind !== "consent.mutual") {
          await canSend();
          return;
        }
        if (change !== "none") {
          const who = change === "friend-off-on" ? f : v;
          pending.push(v3Put(who, false));
          await until("push OFF committed", async () => !await isOn(id, who));
          pending.push(v3Put(who, true));
          await until("push ON committed", () => isOn(id, who));
        }
        results.push(await canSend());
        done = true;
      };
      const pending: Array<Promise<{ statusCode: number }>> = [];
      app.notice.pause();
      try {
        expect((await legacyPut(id, f, true)).statusCode).toBe(200);
        await until("push checked", () => done);
        expect(results).toEqual([change === "none"]);
        for (const reply of pending) expect((await reply).statusCode).toBe(200);
      } finally {
        onPush = undefined;
        app.notice.resume();
        await app.notice.drain();
      }
    });
  }
});
