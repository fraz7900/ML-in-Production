// T-030 slice 6b (design #106 section 11 W2 "Event protocol yaarian.v3", 11.5 item 4; D-182): the v3 socket protocol is
// negotiated by subprotocol only when CONSENT_V3_ENABLED is on, mirrors v2 with `v: 3`, and mints the ordered offer for
// every consent.updated at dispatch. v1 and v2 sockets are unchanged and never see v3 frames. Real Postgres and sockets.
import { randomUUID } from "node:crypto";

import {
  newOpaqueId, OrderedConsentReply, RegisterResponse, ServerEvent, ServerEventV2, ServerEventV3,
} from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import * as database from "./db.js";
import { Delivery } from "./delivery.js";
import { openReceipt } from "./consent/receipts.js";

import { buildApp, startServer } from "./app.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (id: string, version = 3) => `/v${version}/friendships/${id}/call-consent`;
const until = async (condition: () => boolean, ms = 4_000) => {
  for (const start = Date.now(); !condition(); await new Promise<void>(resolve => setTimeout(resolve, 20))) {
    if (Date.now() - start > ms) throw new Error("timed out");
  }
};

describe.skipIf(skipDbTests)("T-030 slice 6b v3 socket protocol (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  const build = (enabled: boolean) => buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: enabled } });
  beforeAll(async () => { suite = await isolatedDatabase(); app = build(true); port = await startServer(app, 0); }, 15_000);
  afterAll(async () => { for (const socket of app?.websocketServer.clients ?? []) socket.terminate(); await app?.close(); await suite?.close(); }, 15_000);

  const send = (method: "GET" | "PUT" | "POST", url: string, who: RegisterResponse, payload?: object, headers: Record<string, string> = {}) =>
    app.inject({ method, url, headers: { authorization: `Bearer ${who.sessionToken}`, ...headers }, ...(payload && { payload }) });
  async function user() {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(),
      handle: `v3_sock_${++counter}`, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    return RegisterResponse.parse(response.json());
  }
  // `computed`: warm by the rule but not yet persisted, so a v2 GET persists it and queues a consent.updated (the edge).
  async function friends(computed = false) {
    const [a, b] = (await Promise.all([user(), user()])).sort((x, y) => (x.accountId < y.accountId ? -1 : 1));
    const id = newOpaqueId("fshp");
    await suite.pool.query(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at) VALUES ($1, $2, $3,
      ${computed ? "now() - interval '25 hours'" : "now()"}, ${computed ? "NULL" : "now()"})`, [id, a!.accountId, b!.accountId]);
    if (computed) {
      for (const sender of [a!, b!]) {
        await suite.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ($1, $2, $3, 'hi', now())",
          [newOpaqueId("msg"), id, sender.accountId]);
      }
    }
    return { id, a: a!, b: b! };
  }
  type Friends = Awaited<ReturnType<typeof friends>>;

  async function watch(who: RegisterResponse, protocol: string) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}/v1/events`, [protocol, who.sessionToken]);
    const frames: Array<Record<string, unknown>> = [];
    const arrived: number[] = [];
    socket.addEventListener("message", event => {
      arrived.push(performance.now());
      frames.push(JSON.parse(String(event.data)) as Record<string, unknown>);
    });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("upgrade failed")), { once: true });
    });
    const closed = new Promise<void>(resolve => socket.addEventListener("close", () => resolve(), { once: true }));
    return { socket, frames, arrived, closed, consent: () => frames.filter(frame => frame.type === "consent.updated") };
  }
  type Watch = Awaited<ReturnType<typeof watch>>;
  const upgrade = (target: number, protocols: string[]) => new Promise<boolean>(resolve => {
    const socket = new WebSocket(`ws://127.0.0.1:${target}/v1/events`, protocols);
    socket.addEventListener("open", () => { socket.close(); resolve(true); }, { once: true });
    socket.addEventListener("error", () => resolve(false), { once: true });
  });

  // Events of one account are delivered in order, so a settings event proves every earlier event was delivered or dropped.
  async function fence(who: RegisterResponse, ...watchers: Watch[]) {
    const minute = 1 + (++counter % 1000);
    expect((await send("PUT", "/v1/me/call-settings", who, { receiveCalls: false, quietHours: { startUtcMinute: minute, endUtcMinute: 1439 } })).statusCode).toBe(200);
    for (const w of watchers) await until(() => w.frames.some(f => f.type === "call_settings.updated" && JSON.stringify(f).includes(`"startUtcMinute":${minute}`)));
  }
  const write = (f: Friends, who: RegisterResponse, fields: object = {}) => send("PUT", path(f.id), who,
    { friendshipId: f.id, enabled: true, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1, ...fields });

  it("negotiates yaarian.v3 by subprotocol only when the switch is on; v1 and v2 stay, and two protocols are refused", async () => {
    const who = await user();
    expect(await upgrade(port, ["yaarian.v3", who.sessionToken])).toBe(true);
    expect(await upgrade(port, ["yaarian.v2", who.sessionToken])).toBe(true);
    expect(await upgrade(port, ["yaarian.v1", who.sessionToken])).toBe(true);
    expect(await upgrade(port, ["yaarian.v3", "yaarian.v2", who.sessionToken])).toBe(false);
    const off = build(false);
    const offPort = await startServer(off, 0);
    try {
      expect(await upgrade(offPort, ["yaarian.v3", who.sessionToken])).toBe(false);
      expect(await upgrade(offPort, ["yaarian.v2", who.sessionToken])).toBe(true);
    } finally {
      for (const socket of off.websocketServer.clients) socket.terminate();
      await off.close();
    }
    expect((await watch(who, "yaarian.v3")).socket.protocol).toBe("yaarian.v3");
  });

  it("echoes a v3 write once to the writer's v3 sockets with the offer the PUT sealed, and to no v2 socket or friend", async () => {
    const f = await friends();
    const [mine3, mine2, theirs3] = [await watch(f.a, "yaarian.v3"), await watch(f.a, "yaarian.v2"), await watch(f.b, "yaarian.v3")];
    const started = performance.now();
    const on = OrderedConsentReply.parse((await write(f, f.a)).json());
    await until(() => mine3.consent().length === 1);
    expect(mine3.arrived[0]! - started).toBeGreaterThanOrEqual(1_950); // the echo is held to the t+2 s release, never ahead of the reply
    await write(f, f.a, { enabled: false, writeSeq: 2 });
    await until(() => mine3.consent().length === 2);
    const [first, second] = mine3.consent().map(frame => ServerEventV3.parse(frame));
    expect(first).toMatchObject({ v: 3, type: "consent.updated", offer: { mine: true, era: 1, ownVersion: on.offer.ownVersion } });
    expect(second).toMatchObject({ offer: { mine: false, ownVersion: on.offer.ownVersion + 1 } });
    const receipt = first!.type === "consent.updated" ? first!.offer.receipt : "";
    expect((await send("POST", `${path(f.id)}/confirm`, f.a, { receipt })).statusCode).toBe(200);
    await fence(f.a, mine3, mine2);
    await fence(f.b, theirs3);
    expect(mine3.consent()).toHaveLength(2);
    expect(mine2.consent()).toHaveLength(0);
    expect(theirs3.consent()).toHaveLength(0);
  });

  it("mints an ordered offer for a legacy producer's consent.updated on a v3 socket, and a v2 offer on a v2 socket", async () => {
    const f = await friends();
    const [v3, v2] = [await watch(f.a, "yaarian.v3"), await watch(f.a, "yaarian.v2")];
    expect((await send("PUT", path(f.id, 2), f.a, { friendshipId: f.id, enabled: true })).statusCode).toBe(200);
    await until(() => v3.consent().length === 1 && v2.consent().length === 1);
    expect(ServerEventV3.parse(v3.consent()[0])).toMatchObject({ v: 3, offer: { mine: true, mutual: false, warmedUp: true, era: 1, ownVersion: 0 } });
    expect(ServerEventV2.parse(v2.consent()[0])).toMatchObject({ v: 2, offer: { mine: true } });
    expect(v2.consent()[0]!.offer).not.toHaveProperty("era");
  });

  it("1323 never shows the friend's toggle on a v3 socket: recipient off and friend on mints mutual false", async () => {
    const f = await friends();
    const a = await watch(f.a, "yaarian.v3");
    for (const [who, enabled] of [[f.b, true], [f.a, true], [f.a, false]] as const) {
      expect((await send("PUT", path(f.id, 2), who, { friendshipId: f.id, enabled })).statusCode).toBe(200);
      // each legacy write is dispatched after the previous one, so the mints below read the toggles of their own step
      if (who === f.a) await until(() => a.consent().length === (enabled ? 1 : 2));
    }
    const [rise, off] = a.consent().map(frame => ServerEventV3.parse(frame));
    expect(rise).toMatchObject({ offer: { mine: true, mutual: true } });
    // B is still on, A is off: the offer must not reveal B's toggle through `mutual`
    expect(off).toMatchObject({ offer: { mine: false, mutual: false } });
  });

  it("mirrors non-consent events with v: 3 and gives every socket only frames of its own protocol", async () => {
    const who = await user();
    const [v3, v2, v1] = [await watch(who, "yaarian.v3"), await watch(who, "yaarian.v2"), await watch(who, "yaarian.v1")];
    await fence(who, v3, v2, v1);
    expect(ServerEventV3.parse(v3.frames[0])).toMatchObject({ v: 3, type: "call_settings.updated" });
    expect(ServerEventV2.parse(v2.frames[0])).toMatchObject({ v: 2 });
    expect(ServerEvent.parse(v1.frames[0])).toMatchObject({ v: 1 });
    for (const [socket, version] of [[v3, 3], [v2, 2], [v1, 1]] as const) expect(socket.frames.every(frame => frame.v === version)).toBe(true);
  });

  it("1301 never mints mutual when A switches off before B switches on", async () => {
    const f = await friends();
    const a = await watch(f.a, "yaarian.v3");
    const original = database.one;
    let dispatch = false;
    let paused = false;
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const hook = vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      const row = await original(db, sql, args);
      if (sql.includes("SELECT own_version::text") && !sql.includes("FOR UPDATE")) dispatch = true;
      if (dispatch && !paused && sql.includes("SELECT 1 FROM consents") && args?.[1] === f.a.accountId) {
        paused = true;
        await wait;
      }
      return row;
    });
    try {
      // Legacy writes: under D-184 a v3 PUT's own echo carries the sealed offer, so only another producer's event is minted at dispatch.
      const legacy = (who: RegisterResponse, enabled: boolean) => send("PUT", path(f.id, 2), who, { friendshipId: f.id, enabled });
      expect((await legacy(f.a, true)).statusCode).toBe(200);
      await until(() => paused || a.consent().length > 0);
      expect(paused).toBe(true);
      // F-T-030-1922: v3 writes take P shared, so A's OFF and B's ON commit inside the paused mint (unlike legacy PUTs,
      // which take P exclusive and wait behind the mint).
      const isOn = async (who: RegisterResponse) => (await suite.pool.query(
        "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [f.id, who.accountId])).rowCount === 1;
      const off = write(f, f.a, { enabled: false });
      for (const start = Date.now(); await isOn(f.a); await new Promise(resolve => setTimeout(resolve, 10))) {
        if (Date.now() - start > 4_000) throw new Error("timed out waiting for A v3 OFF");
      }
      const bOn = write(f, f.b, { enabled: true });
      for (const start = Date.now(); !await isOn(f.b); await new Promise(resolve => setTimeout(resolve, 10))) {
        if (Date.now() - start > 4_000) throw new Error("timed out waiting for B v3 ON");
      }
      release();
      expect((await off).statusCode).toBe(200);
      expect((await bOn).statusCode).toBe(200);
    } finally {
      hook.mockRestore();
      release();
    }
    await fence(f.a, a);
    expect(a.consent().length).toBeGreaterThan(0);
    for (const frame of a.consent()) expect(frame).toMatchObject({ offer: { mutual: false } });
  });

  it("1302 drops a queued legacy mutual rise after revoke on both protocols", async () => {
    const f = await friends();
    const legacy = (who: RegisterResponse, enabled: boolean) =>
      send("PUT", path(f.id, 2), who, { friendshipId: f.id, enabled });
    expect((await legacy(f.a, true)).statusCode).toBe(200);
    const v3 = await watch(f.a, "yaarian.v3");
    const v2 = await watch(f.a, "yaarian.v2");
    await fence(f.a, v3, v2);
    const before = [v3.consent().length, v2.consent().length];
    let paused = false;
    let release!: () => void;
    const wait = new Promise<void>(resolve => { release = resolve; });
    const original = Delivery.prototype.event;
    const hook = vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, ...args) {
      if (args[0].includes(f.a.accountId) && args[1].type === "consent.updated") {
        paused = true;
        await wait;
      }
      return original.apply(this, args);
    });
    try {
      expect((await legacy(f.b, true)).statusCode).toBe(200);
      await until(() => paused);
      expect((await legacy(f.b, false)).statusCode).toBe(200);
    } finally {
      hook.mockRestore();
      release();
    }
    await fence(f.a, v3, v2);
    expect([v3.consent().length, v2.consent().length]).toEqual(before);
  });

  it("1303 holds the writer echo until release and expires its receipt from ingress", async () => {
    const f = await friends();
    const a = await watch(f.a, "yaarian.v3");
    const lock = await suite.pool.connect();
    await lock.query("BEGIN");
    await lock.query("SELECT 1 FROM consent_owners WHERE friendship_id = $1 AND account_id = $2 FOR UPDATE", [f.id, f.a.accountId]);
    let received = 0;
    a.socket.addEventListener("message", () => { received ||= Date.now(); });
    const start = Date.now();
    const response = write(f, f.a);
    try {
      await new Promise(resolve => setTimeout(resolve, 350));
    } finally {
      await lock.query("ROLLBACK");
      lock.release();
    }
    expect((await response).statusCode).toBe(200);
    await until(() => a.consent().length > 0);
    const frame = ServerEventV3.parse(a.consent()[0]);
    if (frame.type !== "consent.updated") throw new Error("missing echo");
    const receipt = openReceipt(frame.offer.receipt, f.a.accountId, f.id, 1)!;
    expect.soft(received - start).toBeGreaterThanOrEqual(1990);
    expect(receipt.expiresAt - start).toBeLessThan(60100);
  });

  it("closes a v3 socket instead of sending an unminted consent event when the era fence refuses the mint", async () => {
    const f = await friends(true);
    const v3 = await watch(f.a, "yaarian.v3");
    await suite.pool.query("UPDATE consent_era SET era = 2");
    try {
      // Legacy writes are era-fenced too (D-180), but a v2 read is not, and it persists the warm-up edge and queues the event.
      expect((await send("GET", path(f.id, 2), f.a)).statusCode).toBe(200);
      await v3.closed;
      expect(v3.consent()).toHaveLength(0);
    } finally {
      await suite.pool.query("UPDATE consent_era SET era = 1");
    }
  });
});
