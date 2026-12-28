import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFile } from "node:fs/promises";
import net from "node:net";
import { setTimeout as delay } from "node:timers/promises";

import {
  CallConsentConfirmed, CallConsentOffer, CallConsentState, CallSettingsState, Friendship, FriendRequest,
  RegisterResponse, ServerEvent, ServerEventV2,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Redis } from "ioredis";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import * as receipts from "./consent/receipts.js";
import * as database from "./db.js";
import { Delivery } from "./delivery.js";
import * as friends from "./friends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (id: string, version = 2) => `/v${version}/friendships/${id}/call-consent`;
function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>(done => { resolve = done; });
  return { promise, resolve };
}

// A peer can disappear without closing the backend's TCP connection.
async function frozenProxy(targetPort: number) {
  let frozen = false;
  const sockets = new Set<net.Socket>();
  const proxy = net.createServer(client => {
    const backend = net.connect(targetPort, "127.0.0.1");
    for (const socket of [client, backend]) {
      sockets.add(socket);
      socket.on("error", () => undefined);
    }
    client.on("data", chunk => { if (!frozen) backend.write(chunk); });
    backend.on("data", chunk => { if (!frozen) client.write(chunk); });
  });
  await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
  return {
    port: (proxy.address() as net.AddressInfo).port,
    freeze() { frozen = true; },
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise<void>(resolve => proxy.close(() => resolve()));
    },
  };
}

describe.skipIf(skipDbTests)("T-028 receipt-confirmed consent", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let port: number;
  let counter = 0;
  let fenceNumber = 0;
  let holdResponse: { url: string; method: string; entered: ReturnType<typeof latch>; release: ReturnType<typeof latch> } | undefined;
  const logs: string[] = [];

  async function start() {
    app = buildApp({ ...db, log: line => logs.push(line) });
    app.addHook("onSend", async (req) => {
      if (req.url === holdResponse?.url && req.method === holdResponse.method) {
        const hold = holdResponse;
        hold.entered.resolve();
        await hold.release.promise;
      }
    });
    port = await startServer(app, 0);
  }

  beforeAll(async () => { db = await isolatedDatabase(); await start(); }, 15_000);
  afterEach(() => {
    holdResponse?.release.resolve();
    holdResponse = undefined;
    for (const socket of app.websocketServer.clients) socket.terminate();
    vi.restoreAllMocks();
    delete eventHooks.gate;
    delete eventHooks.passed;
  });
  afterAll(async () => { await app?.close(); await db?.close(); }, 15_000);

  const headers = (who: RegisterResponse) => ({ authorization: `Bearer ${who.sessionToken}` });
  const send = (method: HTTPMethods, url: string, who?: RegisterResponse, payload?: object) => app.inject({
    method, url, ...(who && { headers: headers(who) }), ...(payload && { payload }),
  });

  async function user() {
    const response = await send("POST", "/v1/accounts", undefined, {
      installId: randomUUID(), handle: `receipt_test_${++counter}`, clientVersion: "1.0.0",
      acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    });
    expect(response.statusCode).toBe(201);
    return RegisterResponse.parse(response.json());
  }

  async function friendship(a: RegisterResponse, b: RegisterResponse, warm = true) {
    const request = FriendRequest.parse((await send("POST", "/v1/friend-requests", a,
      { to: b.accountId, introPromptId: "new_here" })).json());
    expect((await send("POST", `/v1/friend-requests/${request.id}/actions`, b,
      { requestId: request.id, action: "accept" })).statusCode).toBe(200);
    const items = (await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>().items;
    const id = Friendship.parse(items.find(item => item.friend === b.accountId)).id;
    if (warm) {
      await age(id);
      for (const who of [a, b]) await chat(who, id);
    }
    return id;
  }

  const age = (id: string) =>
    db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
  async function chat(who: RegisterResponse, id: string) {
    expect((await send("POST", `/v1/friendships/${id}/messages`, who, { friendshipId: id, text: "hello" })).statusCode)
      .toBe(201);
  }

  type Reply = Awaited<ReturnType<typeof send>>;
  function offer(reply: Reply) {
    expect(reply.statusCode).toBe(200);
    return CallConsentOffer.parse(reply.json());
  }

  const get = async (who: RegisterResponse, id: string) => offer(await send("GET", path(id), who));
  const put = async (who: RegisterResponse, id: string, enabled: boolean) =>
    offer(await send("PUT", path(id), who, { friendshipId: id, enabled }));
  const post = (who: RegisterResponse, id: string, receipt: string) =>
    send("POST", path(id) + "/confirm", who, { receipt });

  async function confirm(who: RegisterResponse, value: CallConsentOffer) {
    const response = await post(who, value.friendshipId, value.receipt);
    expect(response.statusCode).toBe(200);
    return CallConsentConfirmed.parse(response.json()).revision;
  }

  async function stored(who: RegisterResponse, id: string) {
    const { rows } = await db.pool.query(`
      SELECT CASE WHEN account_a = $2 THEN consent_confirmed_revision_a ELSE consent_confirmed_revision_b END AS revision,
        CASE WHEN account_a = $2 THEN consent_confirmed_value_a ELSE consent_confirmed_value_b END AS value,
        CASE WHEN account_a = $2 THEN consent_generation_a ELSE consent_generation_b END AS generation
      FROM friendships WHERE id = $1
    `, [id, who.accountId]);
    return rows[0] as { revision: string | null; value: number | null; generation: string };
  }

  async function setup() {
    const [viewer, friend] = await Promise.all([user(), user()]);
    const id = await friendship(viewer, friend, false);
    expect(await confirm(viewer, await get(viewer, id))).toBe(1);
    await age(id);
    await chat(viewer, id);
    await chat(friend, id);
    expect(await confirm(viewer, await get(viewer, id))).toBe(2);
    expect(await confirm(viewer, await put(viewer, id, true))).toBe(3);
    return { viewer, friend, id };
  }

  async function watch(who: RegisterResponse, version = 2, target = port) {
    const socket = new WebSocket(`ws://127.0.0.1:${target}/v1/events`, [`yaarian.v${version}`, who.sessionToken]);
    const raw: unknown[] = [];
    socket.addEventListener("message", event => raw.push(JSON.parse(String(event.data))));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("WebSocket upgrade failed")), { once: true });
    });
    expect(socket.protocol).toBe(`yaarian.v${version}`);
    const closed = new Promise<void>(resolve => socket.addEventListener("close", () => resolve(), { once: true }));
    const v2 = () => raw.map(frame => ServerEventV2.parse(frame));
    return {
      raw,
      consent: () => v2().flatMap(e => e.type === "consent.updated" ? [e.offer] : []),
      settings: () => v2().flatMap(e => e.type === "call_settings.updated" ? [e.settings] : []),
      async close() { socket.close(); await closed; },
    };
  }

  async function settings(who: RegisterResponse, minute: number) {
    const result = await send("PUT", "/v1/me/call-settings", who,
      { receiveCalls: false, quietHours: { startUtcMinute: minute, endUtcMinute: 1000 } });
    expect(result.statusCode).toBe(200);
    return CallSettingsState.parse(result.json());
  }

  // One spy on Delivery.event serves the queue fence and the dispatch gate (a second spyOn on the same method would wrap itself).
  const realEvent = Delivery.prototype.event;
  const eventHooks: { gate?: (accounts: string[], body: Parameters<Delivery["event"]>[1]) => Promise<void>;
    passed?: (body: Parameters<Delivery["event"]>[1]) => void } = {};
  function spyOnEvent() {
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, ...args) {
      await eventHooks.gate?.(accounts, body);
      await realEvent.call(this, accounts, body, ...args);
      eventHooks.passed?.(body);
    });
  }

  function queueFence() {
    const passed = latch();
    const minute = ++fenceNumber;
    spyOnEvent();
    eventHooks.passed = (body) => {
      if (body.type === "call_settings.updated" && body.settings.quietHours?.startUtcMinute === minute) passed.resolve();
    };
    return async (who: RegisterResponse) => {
      await settings(who, minute);
      await passed.promise;
    };
  }

  function gateViewer(id: string, who: RegisterResponse) {
    const entered = latch(), release = latch(), finished = latch();
    // T-029 S5b (D-155 item 2, the re-point S2 owed): the consent routes take their friendship check through keyedActiveFriendship
    // now (pair keys, no account lock), so the gate stands at that one call, in the same place: before any lock of the route.
    const original = friends.keyedActiveFriendship;
    let consumed = false;
    vi.spyOn(friends, "keyedActiveFriendship").mockImplementation(async (...args) => {
      if (args[1] !== id || args[2] !== who.accountId || consumed) return original(...args);
      consumed = true;
      entered.resolve();
      await release.promise;
      try { return await original(...args); } finally { finished.resolve(); }
    });
    return { entered: entered.promise, release: release.resolve, finished: finished.promise };
  }

  // T-029 S5b (D-155 item 2): a queued consent event reaches the viewer's socket through a keyed authorization, so the dispatcher
  // holds the pair keys from the start of its transaction. The tests that park the dispatch of the friend's write and then change the
  // pair (block, an exclusive legacy write) must park it BEFORE that transaction, where it still holds nothing: the first
  // consent.updated for this viewer and friendship waits here, then runs. (The route gates above stay at the friendship check.)
  function gateDispatch(id: string, who: RegisterResponse) {
    const entered = latch(), release = latch(), finished = latch();
    let consumed = false;
    spyOnEvent();
    eventHooks.gate = async (accounts, body) => {
      if (consumed || !accounts.includes(who.accountId) || body.type !== "consent.updated" || body.state.friendshipId !== id) return;
      consumed = true;
      entered.resolve();
      await release.promise;
      finished.resolve();
    };
    return { entered: entered.promise, release: release.resolve, finished: finished.promise };
  }

  async function unchanged(viewer: RegisterResponse, id: string, before: Awaited<ReturnType<typeof stored>>) {
    expect(await stored(viewer, id)).toEqual(before);
    const current = await get(viewer, id);
    expect(current).toMatchObject({ mine: true, mutual: false, warmedUp: true });
    expect(await confirm(viewer, current)).toBe(3);
  }

  it("offers are randomized, unnumbered, and leave existing v1 GET/PUT unnumbered", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await friendship(a, b);
    const first = await put(a, id, true);
    const second = await get(a, id);
    expect(first).toMatchObject({ friendshipId: id, mine: true, mutual: false, warmedUp: true });
    expect(second).toEqual({ ...first, receipt: expect.any(String) });
    expect(second.receipt).not.toBe(first.receipt);
    for (const [method, payload] of [["GET", undefined], ["PUT", { friendshipId: id, enabled: true }]] as const) {
      const reply = await send(method, path(id, 1), a, payload);
      expect(reply.statusCode).toBe(200);
      expect(CallConsentState.parse(reply.json())).toEqual({ friendshipId: id, mine: true, mutual: false, warmedUp: true });
    }
    expect(await stored(a, id)).toEqual({ revision: null, value: null, generation: "0" });
    expect(await stored(b, id)).toEqual({ revision: null, value: null, generation: "0" });
  });

  it("301 frozen TCP during repeated mutual cycles stays at revision 3 after restart", async () => {
    const { viewer, friend, id } = await setup();
    const before = await stored(viewer, id);
    const proxy = await frozenProxy(port);
    const fence = queueFence();
    try {
      const stream = await watch(viewer, 2, proxy.port);
      proxy.freeze();
      await put(friend, id, true);
      await fence(viewer);
      await put(friend, id, false);
      for (let i = 0; i < 2; i++) {
        await put(friend, id, true);
        await put(friend, id, false);
      }
      expect(stream.raw).toEqual([]);
      expect(await stored(viewer, id)).toEqual(before);
    } finally { await proxy.close(); }
    await app.close();
    await start();
    await unchanged(viewer, id, before);
  });

  // The mutual-rise authorizer (noticeAuthorize) reads the friendship and stamps in one readNotice statement.
  // Only take a readNotice whose transaction has already locked a session row (the dispatcher, not the notice job).
  function gateDispatcherRead(id: string) {
    const entered = latch(), release = latch(), finished = latch();
    const original = database.one;
    let consumed = false;
    const dispatchers = new WeakSet<object>();
    vi.spyOn(database, "one").mockImplementation(async (db, sql, args) => {
      if (sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) dispatchers.add(db as object);
      if (consumed || !dispatchers.has(db as object) || !sql.includes("n.announced_a::text") || args?.[0] !== id) {
        return original(db, sql, args);
      }
      consumed = true;
      entered.resolve();
      await release.promise;
      try { return await original(db, sql, args); } finally { finished.resolve(); }
    });
    return { entered: entered.promise, release: release.resolve, finished: finished.promise };
  }

  it("601 closing the last viewer socket during account acquisition leaves the watermark unchanged", async () => {
    const { viewer, friend, id } = await setup();
    const before = await stored(viewer, id);
    const stream = await watch(viewer);
    const sends = vi.spyOn([...app.websocketServer.clients].at(-1)!, "send");
    // The gate is inside the dispatch authorization (noticeAuthorize's readNotice), so the socket closes while the
    // authorization is under way and only the readyState check after it stands before the send (F-T-029-2445).
    const gate = gateDispatcherRead(id);
    const fence = queueFence();
    try {
      await put(friend, id, true);
      await gate.entered;
      await stream.close();
    } finally { gate.release(); }
    await gate.finished;
    await fence(viewer);
    expect(sends).not.toHaveBeenCalled();
    expect(stream.consent()).toEqual([]);
    expect(await stored(viewer, id)).toEqual(before);
    await put(friend, id, false);
    await unchanged(viewer, id, before);
  });

  it.each(["CLOSING", "over buffer limit", "corked"])("602 %s cannot advance a watermark", async condition => {
    const { viewer, friend, id } = await setup();
    const before = await stored(viewer, id);
    const stream = await watch(viewer);
    const socket = [...app.websocketServer.clients].at(-1)!;
    const transport = (socket as unknown as { _socket: net.Socket })._socket;
    const fence = queueFence();
    if (condition === "CLOSING") {
      transport.pause();
      socket.close();
      expect(socket.readyState).toBe(socket.CLOSING);
    } else if (condition === "over buffer limit") {
      Object.defineProperty(socket, "bufferedAmount", { configurable: true, value: 256_001 });
    } else {
      transport.cork();
      socket.ping();
      expect(socket.bufferedAmount).toBeGreaterThan(0);
    }

    await put(friend, id, true);
    await fence(viewer);
    expect(stream.raw).toEqual([]);
    expect(await stored(viewer, id)).toEqual(before);
    await put(friend, id, false);
    socket.terminate();
    await unchanged(viewer, id, before);
  });

  it.each([603, 605])("%s and 302 discard stale mutual jobs before send", async finding => {
    const { viewer, friend, id } = await setup();
    const before = await stored(viewer, id);
    const stream = await watch(viewer);
    const gate = gateDispatch(id, viewer);
    const fence = queueFence();
    const own: CallConsentOffer[] = [];
    try {
      await put(friend, id, true);
      await gate.entered;
      if (finding === 603) {
        own.push(await put(viewer, id, false), await put(viewer, id, true));
      } else {
        await put(friend, id, false);
      }
    } finally { gate.release(); }
    await fence(viewer);
    await expect.poll(() => stream.settings().length).toBe(1);
    expect(stream.consent()).toEqual(own);
    expect(await stored(viewer, id)).toEqual(before);
    if (finding === 603) await put(friend, id, false);
    await unchanged(viewer, id, before);
  });

  it("901 / 1002 / D-116 mints a fresh receipt at dispatch and confirms directly", async () => {
    const { viewer, friend, id } = await setup();
    const equal = await get(viewer, id);
    const stream = await watch(viewer);
    const gate = gateDispatch(id, viewer);
    const fence = queueFence();
    const issueOffer = receipts.issueOffer;
    const queuedReceipts: string[] = [];
    vi.spyOn(receipts, "issueOffer").mockImplementation((state, account, generation) => {
      const offer = issueOffer(state, account, generation);
      if (account === viewer.accountId && state.mutual) queuedReceipts.push(offer.receipt);
      return offer;
    });
    try {
      await put(friend, id, true);
      await gate.entered;
      expect(await confirm(viewer, equal)).toBe(3);
    } finally { gate.release(); }
    await fence(viewer);
    await expect.poll(() => stream.settings().length).toBe(1);
    expect(stream.consent()).toHaveLength(1);
    const delivered = stream.consent()[0]!;
    expect(delivered).toMatchObject({ friendshipId: id, mine: true, mutual: true, warmedUp: true });
    // The receipt minted on the stale base is never delivered; the one the client holds was minted at dispatch.
    expect(queuedReceipts.length).toBeGreaterThanOrEqual(2);
    expect(queuedReceipts.slice(0, -1)).not.toContain(delivered.receipt);
    expect(queuedReceipts.at(-1)).toBe(delivered.receipt);
    const beforeConfirm = await stored(viewer, id);
    expect(await confirm(viewer, delivered)).toBe(4);
    expect(await stored(viewer, id)).toMatchObject({ revision: "4", value: 7 });
    expect(beforeConfirm).toMatchObject({ revision: "3" });
    const replay = await post(viewer, id, delivered.receipt);
    expect(replay.statusCode).toBe(409);
  });

  it("D-116 a projection that is no longer current at dispatch gets no receipt", async () => {
    const { viewer, friend, id } = await setup();
    const equal = await get(viewer, id);
    const stream = await watch(viewer);
    const gate = gateDispatch(id, viewer);
    const fence = queueFence();
    const issueOffer = receipts.issueOffer;
    const mutualMints: string[] = [];
    vi.spyOn(receipts, "issueOffer").mockImplementation((state, account, generation) => {
      const offer = issueOffer(state, account, generation);
      if (account === viewer.accountId && state.mutual) mutualMints.push(offer.receipt);
      return offer;
    });
    try {
      await put(friend, id, true);
      await gate.entered;
      expect(await confirm(viewer, equal)).toBe(3);
      await put(friend, id, false);
    } finally { gate.release(); }
    await fence(viewer);
    await expect.poll(() => stream.settings().length).toBe(1);
    expect(stream.consent()).toEqual([]);
    // Only the receipt minted when the job was queued exists. No fresh one was minted for the revoked projection.
    expect(mutualMints).toHaveLength(1);
    expect(await confirm(viewer, await get(viewer, id))).toBe(3);
  });

  it("D-116 the fresh receipt shows only the mutual projection and keeps the friend's toggle private", async () => {
    const { viewer, friend, id } = await setup();
    const equal = await get(viewer, id);
    expect(equal).toMatchObject({ mine: true, mutual: false });
    const stream = await watch(viewer);
    const v1 = await watch(viewer, 1);
    const gate = gateDispatch(id, viewer);
    const fence = queueFence();
    try {
      await put(friend, id, true);
      await gate.entered;
      expect(await confirm(viewer, equal)).toBe(3);
    } finally { gate.release(); }
    await fence(viewer);
    await expect.poll(() => stream.settings().length).toBe(1);
    const [delivered] = stream.consent();
    // Exactly the keys of the mutual projection plus the opaque receipt; nothing about when or whether the friend toggled.
    expect(Object.keys(delivered!).sort()).toEqual(["friendshipId", "mine", "mutual", "receipt", "warmedUp"]);
    expect(delivered).toMatchObject({ mine: true, mutual: true, warmedUp: true });
    expect(delivered!.receipt).not.toContain(friend.accountId);
    // A v1 socket still gets the unnumbered projection event, with no receipt field.
    const legacy = ServerEvent.parse(v1.raw.find(frame => (frame as { type?: string }).type === "consent.updated"));
    expect(JSON.stringify(legacy)).not.toContain("receipt");
    // Without a mutual offer the friend's toggle does not change the response to the viewer's own receipt.
    await put(friend, id, false);
    const outcomes: number[] = [];
    for (const on of [true, false]) {
      await put(friend, id, on);
      const own = await get(viewer, id);
      outcomes.push((await post(viewer, id, own.receipt)).statusCode);
    }
    expect(outcomes).toEqual([200, 200]);
  });

  it("604 fences both sessions, requires own echoes and races confirmation of distinct offers", async () => {
    const { viewer, friend, id } = await setup();
    const token = "yr1_" + randomBytes(32).toString("base64url");
    await db.pool.query("INSERT INTO sessions (token_hash, account_id, expires_at) VALUES ($1, $2, $3)",
      [createHash("sha256").update(token).digest("hex"), viewer.accountId, viewer.expiresAt]);
    const second = RegisterResponse.parse({ ...viewer, sessionToken: token });
    const streams = await Promise.all([watch(viewer), watch(second), watch(friend)]);
    const [off, on, friendOn] = await Promise.all([
      put(viewer, id, false), put(second, id, true), put(friend, id, true),
    ]);
    const replies = await Promise.all([settings(viewer, 501), settings(second, 502), settings(friend, 503)]);
    for (const stream of streams.slice(0, 2)) {
      await expect.poll(() => stream.settings().length).toBe(2);
      expect(stream.settings().map(s => s.revision)).toEqual([2, 3]);
      expect(stream.settings()).toEqual(expect.arrayContaining(replies.slice(0, 2)));
      expect(stream.consent()).toEqual(expect.arrayContaining([off, on]));
    }
    await expect.poll(() => streams[2]!.settings()).toEqual([replies[2]]);
    expect(streams[2]!.consent()).toContainEqual(friendOn);
    const competing = await Promise.all([post(viewer, id, off.receipt), post(second, id, on.receipt)]);
    expect(competing.map(r => r.statusCode).sort()).toEqual([200, 409]);
    const winner = competing[0]!.statusCode === 200 ? off : on;
    const revision = CallConsentConfirmed.parse(competing.find(r => r.statusCode === 200)!.json()).revision;
    const value = ({ mine, mutual, warmedUp }: CallConsentOffer) => ({ mine, mutual, warmedUp });
    expect(revision).toBe(winner.mine && !winner.mutual ? 3 : 4);
    const final = await put(second, id, true);
    expect(final).toMatchObject({ mine: true, mutual: true });
    const firstRead = await get(viewer, id);
    const firstRevision = await confirm(viewer, firstRead);
    expect(firstRevision).toBe(revision + Number(!winner.mutual));
    const secondRead = await get(second, id);
    expect(value(secondRead)).toEqual(value(firstRead));
    expect(await confirm(second, secondRead)).toBe(firstRevision);
    const finalSettings = await send("GET", "/v1/me/call-settings", second);
    expect(finalSettings.json()).toEqual(replies.find(s => s.revision === 3));
  });

  function holdNextResponse(url: string, method: string) {
    const hold = { url, method, entered: latch(), release: latch() };
    holdResponse = hold;
    return hold;
  }

  function realRequest(method: string, url: string, who: RegisterResponse, payload?: object) {
    const closed = latch();
    app.server.once("request", (_, res) => res.once("close", closed.resolve));
    const controller = new AbortController();
    const response = fetch(`http://127.0.0.1:${port}${url}`, {
      method, headers: { ...headers(who), ...(payload && { "content-type": "application/json" }) },
      ...(payload && { body: JSON.stringify(payload) }), signal: controller.signal,
    }).then(() => "response", () => "aborted");
    return async () => {
      controller.abort();
      expect(await response).toBe("aborted");
      await closed.promise;
    };
  }

  it.each(["success", "lost POST", "lost response"])("606 and 302 persist exactly when confirmation commits (%s)", async loss => {
    const { viewer, friend, id } = await setup();
    const before = await stored(viewer, id);
    const stream = await watch(viewer);
    await put(friend, id, true);
    await expect.poll(() => stream.consent().length).toBe(1);
    const mutual = stream.consent()[0]!;
    expect(mutual.mutual).toBe(true);
    expect(await stored(viewer, id)).toEqual(before);
    const url = path(id) + "/confirm";
    if (loss === "success") expect(await confirm(viewer, mutual)).toBe(4);
    if (loss === "lost response") {
      const hold = holdNextResponse(url, "POST");
      const abort = realRequest("POST", url, viewer, { receipt: mutual.receipt });
      try {
        await hold.entered.promise;
        await abort();
      } finally { hold.release.resolve(); }
    }
    if (loss === "lost POST") {
      // Break the transport with the POST only partly delivered, before Fastify can parse the body.
      const entered = latch(), closed = latch();
      app.server.once("request", (_, res) => {
        res.once("close", closed.resolve);
        entered.resolve();
      });
      const client = net.connect(port, "127.0.0.1");
      client.write(`POST ${url} HTTP/1.1\r\nHost: localhost\r\nAuthorization: ${headers(viewer).authorization}\r\n` +
        "Content-Type: application/json\r\nContent-Length: 400\r\n\r\n{");
      await entered.promise;
      client.destroy();
      await closed.promise;
    }
    const committed = loss !== "lost POST";
    // Inspect before a read or revoke could conceal a lost write.
    if (committed) {
      expect(await stored(viewer, id)).toEqual({ revision: "4", value: 7, generation: "4" });
    } else expect(await stored(viewer, id)).toEqual(before);
    await put(friend, id, false);
    const current = await get(viewer, id);
    expect(current.mutual).toBe(false);
    expect(await confirm(viewer, current)).toBe(committed ? 5 : 3);
    const fence = queueFence();
    await fence(viewer);
    expect(stream.consent()).toEqual([mutual]);
  });

  it.each(["before locks", "after snapshot"])("607 a real GET abort %s leaves no confirmed observation", async phase => {
    const { viewer, friend, id } = await setup();
    const before = await stored(viewer, id);
    const hold = holdNextResponse(path(id), "GET");
    if (phase === "after snapshot") await put(friend, id, true);
    const gate = phase === "before locks" ? gateViewer(id, viewer) : undefined;
    const abort = realRequest("GET", path(id), viewer);
    try {
      await (gate?.entered ?? hold.entered.promise);
      await abort();
      if (gate) await put(friend, id, true);
    } finally { gate?.release(); hold.release.resolve(); }
    await gate?.finished;
    holdResponse = undefined;
    await put(friend, id, false);
    await unchanged(viewer, id, before);
  });

  it("binds receipts to both IDs, rotates equality, and accepts a delayed historical offer", async () => {
    const { viewer, friend, id } = await setup();
    const original = await get(viewer, id);
    await put(friend, id, true);
    const mutual = await get(viewer, id);
    await put(friend, id, false);
    const fresh = await get(viewer, id);
    expect(await confirm(viewer, fresh)).toBe(3);
    for (const receipt of [original.receipt, mutual.receipt, fresh.receipt]) {
      expect((await post(viewer, id, receipt)).json()).toEqual({ error: "conflict" });
    }

    await put(friend, id, true);
    const historical = await get(viewer, id);
    const otherId = await friendship(viewer, await user());
    const forged = historical.receipt.slice(0, 4) + (historical.receipt[4] === "A" ? "B" : "A") + historical.receipt.slice(5);
    for (const [who, target, receipt] of [
      [friend, id, historical.receipt], [viewer, otherId, historical.receipt], [viewer, id, forged],
    ] as const) {
      const result = await post(who, target, receipt);
      expect(result.statusCode).toBe(409);
      expect(result.json()).toEqual({ error: "conflict" });
    }
    await put(friend, id, false);
    expect(await confirm(viewer, historical)).toBe(4);
    expect(await confirm(viewer, await get(viewer, id))).toBe(5);
    expect(logs.join("")).not.toContain("cr1_");
  });

  it("1401 rejects a different viewer on the same friendship at equal generations", async () => {
    const [viewer, friend] = await Promise.all([user(), user()]);
    const id = await friendship(viewer, friend, false);
    const issued = await get(viewer, id);
    const unconfirmed = { revision: null, value: null, generation: "0" };
    expect(await stored(viewer, id)).toEqual(unconfirmed);
    expect(await stored(friend, id)).toEqual(unconfirmed);

    const result = await post(friend, id, issued.receipt);
    expect(result.statusCode).toBe(409);
    expect(result.json()).toEqual({ error: "conflict" });
    expect(await stored(viewer, id)).toEqual(unconfirmed);
    expect(await stored(friend, id)).toEqual(unconfirmed);
    expect(await confirm(viewer, issued)).toBe(1);
  });

  it("1401 rejects a different friendship for the same viewer at equal generations", async () => {
    const [viewer, first, second] = await Promise.all([user(), user(), user()]);
    const source = await friendship(viewer, first, false);
    const target = await friendship(viewer, second, false);
    const issued = await get(viewer, source);
    const unconfirmed = { revision: null, value: null, generation: "0" };
    expect(await stored(viewer, source)).toEqual(unconfirmed);
    expect(await stored(viewer, target)).toEqual(unconfirmed);

    const result = await post(viewer, target, issued.receipt);
    expect(result.statusCode).toBe(409);
    expect(result.json()).toEqual({ error: "conflict" });
    expect(await stored(viewer, source)).toEqual(unconfirmed);
    expect(await stored(viewer, target)).toEqual(unconfirmed);
    expect(await confirm(viewer, issued)).toBe(1);
  });

  // T-029 S5b (D-155 item 2): the blocker held the friend's account row FOR UPDATE, which confirm no longer waits for; it now holds the
  // pair key P(viewer, friend) exclusively (what a block or an unfriend holds), which confirm waits for under the same 3 s lock
  // timeout. Every assertion is unchanged.
  it("1402 returns 500 on a held pair lock and preserves the receipt for retry", async () => {
    const { viewer, friend, id } = await setup();
    const issued = await put(viewer, id, false);
    const before = await stored(viewer, id);
    const blocker = await db.pool.connect();
    const watchdog = new AbortController();
    let pending: ReturnType<typeof post> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)",
        [[viewer.accountId, friend.accountId]]);
      pending = post(viewer, id, issued.receipt);
      // Hold the lock until the endpoint returns. The watchdog only bounds a broken test.
      const result = await Promise.race([
        pending,
        delay(7_000, undefined, { signal: watchdog.signal }).then(() => {
          throw new Error("Confirmation did not return while the pair lock was held");
        }),
      ]);
      expect(result.statusCode).toBe(500);
      expect(result.json()).toEqual({ error: "internal" });
      expect(await stored(viewer, id)).toEqual(before);
    } finally {
      watchdog.abort();
      try { await blocker.query("ROLLBACK"); } finally { blocker.release(); }
      await pending;
    }

    expect(await confirm(viewer, issued)).toBe(4);
  }, 15_000);

  it("checks expiry after account acquisition, with the deadline itself expired", async () => {
    const { viewer, id } = await setup();
    const before = await stored(viewer, id);
    const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
    const receipt = (await get(viewer, id)).receipt;
    const gate = gateViewer(id, viewer);
    const request = post(viewer, id, receipt);
    try {
      await gate.entered;
      now.mockReturnValue(1_800_000_060_000);
    } finally { gate.release(); }
    const result = await request;
    expect(result.statusCode).toBe(410);
    expect(result.json()).toEqual({ error: "receipt_expired" });
    expect(await stored(viewer, id)).toEqual(before);
  });

  it.each(["block", "unfriend"])("retirement by %s hides receipt validity and drops queued friend offers", async kind => {
    const { viewer, friend, id } = await setup();
    const before = await stored(viewer, id);
    const pending = await get(viewer, id);
    const stream = await watch(viewer);
    const gate = gateDispatch(id, viewer);
    const fence = queueFence();
    try {
      await put(friend, id, true);
      await gate.entered;
      if (kind === "block") {
        expect((await send("POST", "/v1/blocks", friend, { accountId: viewer.accountId })).statusCode).toBe(204);
      } else {
        // Pre-existing backend has no unfriend endpoint. Exercise its persisted retirement marker.
        await db.pool.query("UPDATE friendships SET removed_at = clock_timestamp() WHERE id = $1", [id]);
      }
    } finally { gate.release(); }
    await fence(viewer);
    await expect.poll(() => stream.settings().length).toBe(1);
    expect(stream.consent()).toEqual([]);
    const result = await post(viewer, id, pending.receipt);
    expect(result.statusCode).toBe(404);
    expect(result.json()).toEqual({ error: "not_found" });
    expect(await stored(viewer, id)).toEqual(before);
    if (kind === "unfriend") {
      const fresh = await friendship(viewer, friend);
      expect(fresh).not.toBe(id);
      expect(await confirm(viewer, await get(viewer, fresh))).toBe(1);
    }
  });

  it("assigns the same revisions to the same confirmed history with or without unobserved cycles", async () => {
    const histories = [];
    for (const noisy of [false, true]) {
      const [viewer, friend] = await Promise.all([user(), user()]);
      const id = await friendship(viewer, friend);
      const observed: Array<Pick<CallConsentOffer, "mine" | "mutual" | "warmedUp"> & CallConsentConfirmed> = [];
      async function observe(value: CallConsentOffer) {
        const revision = await confirm(viewer, value);
        observed.push({ mine: value.mine, mutual: value.mutual, warmedUp: value.warmedUp, revision });
      }
      await observe(await get(viewer, id)); // Mine off.
      if (noisy) {
        await put(friend, id, true);
        const hidden = await get(viewer, id);
        expect(hidden).toMatchObject({ mine: false, mutual: false });
        await put(friend, id, false);
      }
      await observe(await put(viewer, id, true)); // X.
      if (noisy) {
        await put(friend, id, true);
        const lost = await get(viewer, id);
        expect(lost.mutual).toBe(true);
        await put(friend, id, false);
      }
      await observe(await get(viewer, id)); // Equal X.
      await put(friend, id, true);
      await observe(await get(viewer, id)); // Y.
      if (noisy) {
        await put(friend, id, false);
        const lost = await get(viewer, id);
        expect(lost.mutual).toBe(false);
        await put(friend, id, true);
      }
      await observe(await get(viewer, id)); // Equal Y.
      await put(friend, id, false);
      await observe(await get(viewer, id)); // X after a confirmed Y.
      expect(observed.map(value => value.revision)).toEqual([1, 2, 2, 3, 3, 4]);
      histories.push(observed);
    }
    expect(histories[1]).toEqual(histories[0]);
  });

  it("distinguishes confirm input errors and rejects mixed-version upgrades", async () => {
    const { viewer, id } = await setup();
    const value = await get(viewer, id);
    const url = path(id) + "/confirm";
    const unauthorized = await send("POST", url, undefined, { receipt: value.receipt });
    expect(unauthorized.statusCode).toBe(401);
    expect(unauthorized.json()).toEqual({ error: "unauthorized" });
    const malformed = await app.inject({
      method: "POST", url, headers: { ...headers(viewer), "content-type": "application/json" }, payload: "{",
    });
    expect(malformed.statusCode).toBe(400);
    expect(malformed.json()).toEqual({ error: "bad_request" });
    const invalid = await send("POST", url, viewer, { receipt: value.receipt, revision: 3 });
    expect(invalid.statusCode).toBe(400);
    expect(invalid.json()).toEqual({ error: "invalid_request" });
    const stranger = await post(await user(), id, value.receipt);
    expect(stranger.statusCode).toBe(404);
    expect(stranger.json()).toEqual({ error: "not_found" });
    const mixed = new WebSocket(`ws://127.0.0.1:${port}/v1/events`,
      ["yaarian.v1", "yaarian.v2", viewer.sessionToken]);
    const event = await new Promise<string>(resolve => {
      mixed.addEventListener("error", () => resolve("error"), { once: true });
      mixed.addEventListener("open", () => { mixed.close(); resolve("open"); }, { once: true });
    });
    expect(event).toBe("error");
  });

  it("1003 returns 500 internal when the confirmation rate store is unavailable", async () => {
    const { viewer, id } = await setup();
    const value = await get(viewer, id);
    const before = await stored(viewer, id);
    vi.spyOn(Redis.prototype, "eval").mockRejectedValueOnce(new Error("test rate store unavailable"));
    const result = await post(viewer, id, value.receipt);
    expect(result.json()).toEqual({ error: "internal" });
    expect(await stored(viewer, id)).toEqual(before);
    expect(result.statusCode).toBe(500);
  });

  it("1003 retains the 429 response when confirmation is rate limited", async () => {
    const { viewer, id } = await setup();
    const value = await get(viewer, id);
    const before = await stored(viewer, id);
    vi.spyOn(Redis.prototype, "eval").mockResolvedValueOnce(61);
    const result = await post(viewer, id, value.receipt);
    expect(result.statusCode).toBe(429);
    expect(result.json()).toEqual({ error: "rate_limited" });
    expect(await stored(viewer, id)).toEqual(before);
  });

  it("1004 rejects a settings PUT carrying revision and preserves the initial settings", async () => {
    const who = await user();
    const url = "/v1/me/call-settings";
    const result = await send("PUT", url, who, { receiveCalls: false, quietHours: null, revision: 9 });
    expect(result.statusCode).toBe(400);
    expect(result.json()).toEqual({ error: "invalid_request" });
    expect((await send("GET", url, who)).json()).toEqual({ receiveCalls: true, quietHours: null, revision: 1 });
  });

  it("matches live versioned replies and frames to the shared consumer fixtures", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await friendship(a, b);
    const stream = await watch(a);
    await put(a, id, true);
    const live = await get(a, id);
    const revision = await confirm(a, live);
    await settings(a, 700);
    await expect.poll(() => stream.settings().length).toBe(1);
    expect(stream.consent()).toHaveLength(1);
    const fixture = JSON.parse(await readFile(new URL("../test-fixtures/consent-receipt-replies.json", import.meta.url), "utf8"));
    const sample = CallConsentOffer.parse(fixture.consentGet);
    const normalize = (value: CallConsentOffer) => ({
      ...value, friendshipId: sample.friendshipId, receipt: sample.receipt,
    });
    expect(normalize(live)).toEqual(sample);
    expect({ revision }).toEqual(CallConsentConfirmed.parse(fixture.consentConfirmed));
    const [consentEvent, settingsEvent] = stream.raw.map(e => ServerEventV2.parse(e))
      .filter(e => e.type === "consent.updated" || e.type === "call_settings.updated");
    if (consentEvent?.type !== "consent.updated" || settingsEvent?.type !== "call_settings.updated") {
      throw new Error("Expected consent then settings");
    }
    const expectedConsent = ServerEventV2.parse(fixture.consentUpdatedEvent);
    const expectedSettings = ServerEventV2.parse(fixture.callSettingsUpdatedEvent);
    expect({ ...consentEvent, eventId: expectedConsent.eventId, offer: normalize(consentEvent.offer) }).toEqual(expectedConsent);
    expect({ ...settingsEvent, eventId: expectedSettings.eventId }).toEqual(expectedSettings);
    expect((await send("GET", "/v1/me/call-settings", a)).json()).toEqual(CallSettingsState.parse(fixture.settingsGet));
    expect(await settings(a, 700)).toEqual(fixture.settingsGet);
  });

  it("lost PUT and echo preserve the watermark across hidden withdrawal cycles", async () => {
    const { viewer, friend, id } = await setup();
    await put(friend, id, true);
    expect(await confirm(viewer, await get(viewer, id))).toBe(4);
    const before = await stored(viewer, id);
    const proxy = await frozenProxy(port);
    try {
      const stream = await watch(viewer, 2, proxy.port);
      proxy.freeze();
      const fence = queueFence();
      const hold = holdNextResponse(path(id), "PUT");
      const abort = realRequest("PUT", path(id), viewer, { friendshipId: id, enabled: false });
      try {
        await hold.entered.promise;
        await abort();
      } finally { hold.release.resolve(); holdResponse = undefined; }
      for (let i = 0; i < 3; i++) {
        await put(friend, id, false);
        await put(friend, id, true);
      }
      await put(viewer, id, true);
      await fence(viewer);
      expect(stream.raw).toEqual([]);
      expect(await stored(viewer, id)).toEqual(before);
      const current = await get(viewer, id);
      expect(current.mutual).toBe(true);
      expect(await confirm(viewer, current)).toBe(4);
    } finally { await proxy.close(); }
  });

  it("sends warm-up offers and same-receipt own echoes alongside legacy projections", async () => {
    const [viewer, friend] = await Promise.all([user(), user()]);
    const id = await friendship(viewer, friend, false);
    const a = await watch(viewer);
    const [b, legacy] = await Promise.all([watch(friend), watch(viewer, 1)]);
    await age(id);
    await chat(viewer, id);
    await chat(friend, id);
    const submitted = await put(viewer, id, true);
    await expect.poll(() => a.consent().length).toBe(2);
    await expect.poll(() => b.consent().length).toBe(1);
    const [warm, own] = a.consent();
    const [friendWarm] = b.consent();
    expect(warm).toMatchObject({ mine: false, mutual: false, warmedUp: true });
    expect(friendWarm).toMatchObject({ mine: false, mutual: false, warmedUp: true });
    expect(friendWarm!.receipt).not.toBe(warm!.receipt);
    expect(own).toEqual(submitted);
    await expect.poll(() => legacy.raw.map(e => ServerEvent.parse(e)).filter(e => e.type === "consent.updated").length)
      .toBe(2);
    expect(legacy.raw.filter(e => ServerEvent.parse(e).type === "consent.updated")).toEqual([
      { v: 1, eventId: expect.any(String), type: "consent.updated",
        state: { friendshipId: id, mine: false, mutual: false, warmedUp: true } },
      { v: 1, eventId: expect.any(String), type: "consent.updated",
        state: { friendshipId: id, mine: true, mutual: false, warmedUp: true } },
    ]);
  });
});
