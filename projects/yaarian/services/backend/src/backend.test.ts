import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";

import {
  Call, ChatMessage, DiscoveryPage, FriendRequest, Friendship, ProfileCard, RegisterResponse,
  ServerEvent, newOpaqueId, type StandardPushPayload, type VoipPushPayload,
} from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { AccessToken, RoomServiceClient } from "livekit-server-sdk";
import { createServer as createHttpServer, request as httpRequest } from "node:http";
import { createServer } from "node:net";
import type { Duplex } from "node:stream";
import { fileURLToPath } from "node:url";
import type { PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { SOCKET_AUTHORIZE_BUDGET_MS } from "./budget.js";
import { lockCall, settleRoomProvisioning } from "./calls/routes.js";
import { DAY_MS } from "./config.js";
import { transact } from "./db.js";
import { change, Delivery, EVENT_PROTOCOL } from "./delivery.js";
import { liveKitMedia, retryRoomCleanup, RoomCreateNotSent, type Media } from "./rooms/media.js";
import { deleteExpiredReports, preserveReport } from "./safety/routes.js";
import { seedProfiles } from "./seed.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { capturedLog } from "./test-log-lines.js";

function latch() {
  let resolve!: () => void;
  const promise = new Promise<void>((done) => { resolve = done; });
  return { promise, resolve };
}

// The operator release documented in README "Operator recovery": $1 call id, $2 nonce.
const OPERATOR_RELEASE = `
  WITH released AS (
    UPDATE room_provisioning SET state = 'released', released_at = clock_timestamp(), updated_at = clock_timestamp()
    WHERE call_id = $1 AND nonce = $2 AND state IN ('sending', 'ambiguous')
      AND pg_try_advisory_xact_lock(hashtextextended('room_send:' || call_id, 0)) RETURNING call_id
  ), cleanup AS (
    UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id IN (SELECT call_id FROM released) RETURNING call_id
  )
  UPDATE calls SET room_retry_at = clock_timestamp() WHERE id IN (SELECT call_id FROM released) AND state = 'accepted'`;

type User = RegisterResponse;
const terms = "2026-12-16";
const requestBody = (handle: string) => ({
  installId: randomUUID(), handle, clientVersion: "1.0.0", acceptedTermsVersion: terms, declaredAdult: true,
});

describe.skipIf(skipDbTests)("backend integration (requires compose; YAARIAN_DB_TESTS=0 skips)", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let fixtureRegistration: ReturnType<typeof buildApp>;
  let origin: string;
  let counter = 0;
  const standard: Array<{ account: string; payload: StandardPushPayload }> = [];
  const voip: Array<{ account: string; payload: VoipPushPayload }> = [];
  const roomsDeleted: string[] = [];
  const roomsOpened = new Set<string>();
  const failRoomOpen = new Set<string>();
  const failRoomClose = new Set<string>();
  let media: Media;
  let liveKit: RoomServiceClient;
  let onVoip: ((payload: VoipPushPayload) => Promise<void>) | undefined;
  let onStandard: ((account: string, payload: StandardPushPayload, signal?: AbortSignal,
    canSend?: () => Promise<boolean>) => Promise<void>) | undefined;

  const sockets = new Set<WebSocket>();
  const logLines: string[] = [];
  const logged = capturedLog();

  beforeAll(async () => {
    db = await isolatedDatabase();
    db.config.ROOM_CLEANUP_ALERT_ATTEMPTS = 2;
    const live = liveKitMedia(db.config);
    liveKit = new RoomServiceClient(db.config.LIVEKIT_URL, db.config.LIVEKIT_API_KEY, db.config.LIVEKIT_API_SECRET);
    media = {
      probe: live.probe,
      async open(id, nonce) {
        if (failRoomOpen.has(id)) throw new RoomCreateNotSent("test provisioning outage");
        roomsOpened.add(id);
        return live.open(id, nonce);
      },
      rooms: live.rooms,
      participants: live.participants,
      remove: live.remove,
      occupied: live.occupied,
      async close(id, identities, onlySid) {
        if (failRoomClose.has(id)) throw new Error("test media outage");
        await live.close(id, identities, onlySid);
        roomsOpened.delete(id);
        roomsDeleted.push(id);
      },
    };
    app = buildApp({ ...db, push: {
      standard(account, payload, signal, canSend) {
        standard.push({ account, payload });
        return onStandard?.(account, payload, signal, canSend);
      },
      voip(account, payload) { voip.push({ account, payload }); return onVoip?.(payload); },
    }, media, log: (line) => { logLines.push(line); logged.log(line); } });
    fixtureRegistration = buildApp({ ...db, redisPrefix: `${db.redisPrefix}_delivery`, media });
    origin = `ws://127.0.0.1:${await startServer(app, 0)}`;
  }, 15_000);

  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
    await fixtureRegistration?.close();
    try {
      await Promise.all([...roomsOpened].map((id) => media.close(id, [])));
    } finally {
      await db?.close();
    }
  }, 15_000);

  function send(method: HTTPMethods, url: string, user?: User, payload?: object) {
    return app.inject({
      method, url, ...(payload ? { payload } : {}),
      ...(user ? { headers: { authorization: `Bearer ${user.sessionToken}` } } : {}),
    });
  }

  async function user(registration = app): Promise<User> {
    const result = await registration.inject({
      method: "POST", url: "/v1/accounts", payload: requestBody(`mint_moth_${++counter}`),
    });
    expect(result.statusCode).toBe(201);
    return RegisterResponse.parse(result.json());
  }

  const deliveryUser = () => user(fixtureRegistration);

  async function watch(user: User) {
    const socket = new WebSocket(`${origin}/v1/events`, [EVENT_PROTOCOL, user.sessionToken]);
    sockets.add(socket);
    const events: ServerEvent[] = [];
    socket.addEventListener("message", (event) => events.push(ServerEvent.parse(JSON.parse(String(event.data)))));
    socket.addEventListener("close", () => sockets.delete(socket), { once: true });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
    expect(socket.protocol).toBe(EVENT_PROTOCOL);
    return { socket, events };
  }

  async function requestFriend(a: User, b: User): Promise<FriendRequest> {
    const response = await send("POST", "/v1/friend-requests", a, { to: b.accountId, introPromptId: "new_here" });
    expect(response.statusCode).toBe(201);
    return FriendRequest.parse(response.json());
  }

  function requestAction(friendRequest: FriendRequest, user: User, action: string) {
    return send("POST", `/v1/friend-requests/${friendRequest.id}/actions`, user, { requestId: friendRequest.id, action });
  }

  async function friends(a: User, b: User): Promise<string> {
    const incoming = await requestFriend(a, b);
    const accepted = await requestAction(incoming, b, "accept");
    expect(accepted.json()).toMatchObject({ status: "accepted" });
    const list = (await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>();
    return Friendship.parse(list.items.find((f) => f.friend === b.accountId)).id;
  }

  const messagePath = (id: string) => `/v1/friendships/${id}/messages`;
  const consentPath = (id: string) => `/v1/friendships/${id}/call-consent`;
  const chat = (from: User, id: string, text = "hello") => send("POST", messagePath(id), from, { friendshipId: id, text });
  const toggle = (from: User, id: string, enabled: boolean) =>
    send("PUT", consentPath(id), from, { friendshipId: id, enabled });
  const ring = (from: User, id: string) => send("POST", "/v1/calls", from, { friendshipId: id });
  const action = (from: User, id: string, action: string) => send("POST", `/v1/calls/${id}/actions`, from, { callId: id, action });
  const token = (from: User, id: string) => send("POST", `/v1/calls/${id}/token`, from);
  // A refused token says no reason (D-345); the request's log line does.
  async function expectRefusedToken(from: User, id: string, reason: string) {
    logged.skip();
    const response = await token(from, id);
    expect([response.statusCode, response.json()]).toEqual([403, { error: "not_accepted" }]);
    expect(await logged.refusals()).toEqual([reason]);
  }
  const block = (from: User, to: User) => send("POST", "/v1/blocks", from, { accountId: to.accountId });
  const profile = (from: User, interests: string[], languages: string[]) => send("PUT", "/v1/me/profile", from, {
    interests, languages,
  });

  async function callEnabled(a: User, b: User) {
    const id = await friends(a, b);
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    await chat(a, id);
    await chat(b, id);
    expect((await toggle(a, id, true)).statusCode).toBe(200);
    expect((await toggle(b, id, true)).json()).toMatchObject({ mutual: true });
    return id;
  }

  async function registeredCall(a: User, id: string): Promise<Call> {
    const response = await ring(a, id);
    expect(response.statusCode).toBe(201);
    return Call.parse(response.json());
  }

  // The signaling handshake uses the same participant JWT as the media clients.
  // Send the JWT in the authorization header so it stays out of the URL.
  function join(jwt: string): Promise<Duplex | null> {
    const url = new URL("/rtc?protocol=15&sdk=js&auto_subscribe=0", db.config.LIVEKIT_URL);
    url.protocol = "http:";
    return new Promise((resolve, reject) => {
      const handshake = httpRequest(url, {
        headers: {
          Authorization: `Bearer ${jwt}`, Connection: "Upgrade", Upgrade: "websocket",
          "Sec-WebSocket-Version": "13", "Sec-WebSocket-Key": randomBytes(16).toString("base64"),
        },
      });
      handshake.once("upgrade", (_response, socket) => {
        socket.on("error", () => socket.destroy());
        socket.resume();
        resolve(socket);
      });
      handshake.once("response", (response) => {
        response.resume();
        resolve(null);
      });
      handshake.once("error", reject);
      handshake.setTimeout(3000, () => handshake.destroy(new Error("LiveKit handshake timed out")));
      handshake.end();
    });
  }

  async function lockAndWait(sql: string, values: unknown[] = []) {
    const client = await db.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql, values);
      const { rows } = await client.query<{ pid: number }>("SELECT pg_backend_pid() AS pid");
      const pid = rows[0]!.pid;
      let released = false;
      return {
        async blocked() {
          await expect.poll(async () => {
            const waiting = await db.pool.query(
              "SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid]);
            return waiting.rowCount;
          }, { timeout: 1_500, interval: 15 }).toBeGreaterThan(0);
        },
        async release() {
          if (released) return;
          released = true;
          try { await client.query("ROLLBACK"); }
          finally { client.release(); }
        },
      };
    } catch (error) {
      client.release(true);
      throw error;
    }
  }

  async function waitPast(deadline: Date) {
    await transact(db.pool, async (client) => {
      await client.query(`SELECT pg_sleep(greatest(0, extract(epoch from ($1::timestamptz - clock_timestamp()))) + 0.02)`,
        [deadline]);
    }, { statementTimeoutMs: 12_000 });
  }

  it("registers an adult pseudonymous account, hashes the session, and authenticates via headers", async () => {
    const body = requestBody("grove_moth");
    for (const invalid of [{ ...body, declaredAdult: false }, { ...body, phone: "555" }, { ...body, handle: "Jane_Smith" },
      { ...body, handle: "New_York" }, { ...body, acceptedTermsVersion: "now" }]) {
      expect((await send("POST", "/v1/accounts", undefined, invalid)).json()).toEqual({ error: "invalid_request" });
    }
    const result = await send("POST", "/v1/accounts", undefined, body);
    const account = RegisterResponse.parse(result.json());
    expect(account.ageAssurance).toBe("declared");
    const { rows } = await db.pool.query("SELECT token_hash FROM sessions WHERE account_id = $1", [account.accountId]);
    expect(rows[0].token_hash).toMatch(/^[a-f0-9]{64}$/);
    expect(rows[0].token_hash).not.toBe(account.sessionToken);
    expect((await send("POST", "/v1/accounts", undefined, requestBody("GROVE_MOTH"))).statusCode).toBe(409);
    expect((await send("GET", `/v1/me/profile?sessionToken=${account.sessionToken}`)).statusCode).toBe(401);
    expect((await send("GET", "/v1/me/profile", account)).json()).toEqual({ error: "not_found" });
    const updated = await profile(account, [], ["en"]);
    expect(ProfileCard.parse(updated.json())).toEqual({ accountId: account.accountId, handle: account.handle,
      interests: [], languages: ["en"] });
    // Since T-048 S3a the same phone replaces an account only while it is unused; this one now has a profile.
    expect((await send("POST", "/v1/accounts", undefined, { ...body, handle: "grove_leaf" })).statusCode).toBe(409);
    expect((await send("GET", "/v1/me/profile", account)).json()).toEqual(updated.json());
    for (const status of ["suspended", "banned"]) {
      await db.pool.query("UPDATE accounts SET status = $2 WHERE id = $1", [account.accountId, status]);
      expect((await send("GET", "/v1/me/profile", account)).json()).toEqual({ error: "suspended" });
    }
    await db.pool.query("UPDATE accounts SET status = 'active' WHERE id = $1", [account.accountId]);
    await db.pool.query("UPDATE sessions SET expires_at = clock_timestamp() WHERE account_id = $1", [account.accountId]);
    expect((await send("GET", "/v1/me/profile", account)).statusCode).toBe(401);
  });

  it("negotiates a fixed WebSocket protocol and suppresses delivery to a deleted session", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await friends(a, b);
    async function rejected(path: string, protocols?: string[]) {
      const socket = new WebSocket(`${origin}${path}`, protocols);
      const result = await new Promise<string>((resolve) => {
        socket.addEventListener("open", () => resolve("open"), { once: true });
        socket.addEventListener("error", () => resolve("error"), { once: true });
      });
      if (socket.readyState === WebSocket.OPEN) socket.close();
      expect(result).toBe("error");
    }
    await rejected(`/v1/events?token=${a.sessionToken}`, [EVENT_PROTOCOL, a.sessionToken]);
    await rejected("/v1/events", [EVENT_PROTOCOL, a.sessionToken, "extra"]);
    await rejected("/v1/events", [a.sessionToken]);
    await rejected("/v1/events", [EVENT_PROTOCOL, "invalid"]);
    await rejected("/v1/events");

    const { socket, events } = await watch(a);
    const closed = new Promise<number>((resolve) => {
      socket.addEventListener("close", (event) => resolve(event.code), { once: true });
    });
    // Suppress the notification here to exercise delivery-time authorization independently.
    await db.pool.query("ALTER TABLE sessions DISABLE TRIGGER notify_session_revocation");
    try {
      await db.pool.query("DELETE FROM sessions WHERE account_id = $1", [a.accountId]);
    } finally {
      await db.pool.query("ALTER TABLE sessions ENABLE TRIGGER notify_session_revocation");
    }
    expect((await send("GET", messagePath(id), a)).statusCode).toBe(401);
    expect((await chat(b, id)).statusCode).toBe(201);
    expect(await closed).toBe(1008);
    expect(events).toEqual([]);
    expect(logLines.join("")).not.toContain(a.sessionToken);
  });

  it("closes idle WebSocket sessions when a session is revoked or the account is banned", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const watchers = await Promise.all([watch(a), watch(b)]);
    const closed = watchers.map(({ socket }) => new Promise<number>((resolve) => {
      socket.addEventListener("close", (event) => resolve(event.code), { once: true });
    }));
    await db.pool.query("DELETE FROM sessions WHERE account_id = $1", [a.accountId]);
    await db.pool.query("UPDATE accounts SET status = 'banned' WHERE id = $1", [b.accountId]);
    expect(await Promise.all(closed)).toEqual([1008, 1008]);
  });

  it("checks session expiry after a lock wait before sending private chat", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const friendship = await friends(a, b);
    const watcher = await watch(b);
    // Shorten the lifetime after connecting so the initial idle timer cannot mask the delivery check.
    const { rows } = await db.pool.query<{ expires_at: Date }>(`
      UPDATE sessions SET expires_at = clock_timestamp() + interval '1 second'
      WHERE account_id = $1 RETURNING expires_at
    `, [b.accountId]);
    const lock = await lockAndWait("SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", [b.accountId]);
    const pending = chat(a, friendship);
    try {
      await lock.blocked();
      await waitPast(rows[0]!.expires_at);
      await lock.release();
      expect((await pending).statusCode).toBe(201);
      await expect.poll(() => watcher.events.length > 0 || watcher.socket.readyState === WebSocket.CLOSED).toBe(true);
      expect(watcher.events).toEqual([]);
      expect(watcher.socket.readyState).toBe(WebSocket.CLOSED);
    } finally {
      await lock.release();
      await pending;
      watcher.socket.close();
    }
  });

  it("releases the sender's account locks while waiting to authorize chat delivery", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const friendship = await friends(a, b);
    const watcher = await watch(b);
    const c = await user();
    const lock = await lockAndWait("SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", [b.accountId]);
    const pending = chat(a, friendship);
    let blocking: ReturnType<typeof block> | undefined;
    try {
      await lock.blocked();
      const sender = await Promise.race([pending, new Promise<null>((resolve) => setTimeout(() => resolve(null), 500))]);
      expect(sender?.statusCode).toBe(201);
      // D-156: the delivery holds the pair key P shared while it waits on b's session row (keys come before sessions SH).
      // Blocks of a THIRD account by either friend share an account with the stuck pair, so they complete within the
      // original 1 s only while the delivery holds no account lock or A key of a or b (F-T-029-541) ...
      const aBlocksC = await Promise.race([block(a, c), new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_000))]);
      expect(aBlocksC?.statusCode).toBe(204);
      const cBlocksB = await Promise.race([block(c, b), new Promise<null>((resolve) => setTimeout(() => resolve(null), 1_000))]);
      expect(cBlocksB?.statusCode).toBe(204);
      // ... and the sender's block of this very pair completes within the delivery's budget plus 1 s (it was 1 s before D-156).
      blocking = block(a, b);
      const completed = await Promise.race([blocking, new Promise<null>((resolve) => setTimeout(() => resolve(null), SOCKET_AUTHORIZE_BUDGET_MS + 1_000))]);
      expect(completed?.statusCode).toBe(204);
      await lock.release();
      expect((await pending).statusCode).toBe(201);
      expect(watcher.events).toEqual([]);
    } finally {
      await lock.release();
      await pending;
      await blocking;
      watcher.socket.close();
    }
  });

  it("closes a naturally expired idle socket without a frame", async () => {
    const account = await user();
    await db.pool.query(`
      UPDATE sessions SET expires_at = clock_timestamp() + interval '600 milliseconds' WHERE account_id = $1
    `, [account.accountId]);
    const { socket, events } = await watch(account);
    try {
      await expect.poll(() => socket.readyState, { timeout: 1_800 }).toBe(WebSocket.CLOSED);
      expect(events).toEqual([]);
    } finally {
      socket.close();
    }
  });

  it("accepts the mobile two-protocol offer, selects the fixed protocol, and delivers a version-one frame", async () => {
    const [sender, recipient] = await Promise.all([user(), user()]);
    // Use the exact client offer rather than sharing a constant with the server.
    const socket = new WebSocket(`${origin}/v1/events`, ["yaarian.v1", recipient.sessionToken]);
    sockets.add(socket);
    const frame = new Promise<ServerEvent>((resolve) => {
      socket.addEventListener("message", (event) => resolve(ServerEvent.parse(JSON.parse(String(event.data)))), { once: true });
    });
    try {
      await expect.poll(() => socket.readyState).toBe(WebSocket.OPEN);
      expect(socket.protocol).toBe("yaarian.v1");
      const request = await requestFriend(sender, recipient);
      expect(await frame).toMatchObject({ v: 1, type: "friend.request.received", request: { id: request.id } });
    } finally {
      socket.close();
    }
  });

  it("seeds 32 profiles and filters stable discovery pages by catalog, blockers and self", async () => {
    await seedProfiles(db.pool);
    await seedProfiles(db.pool);
    const a = await user();
    const b = await user();
    const c = await user();
    const unset = await user();
    const catalog = await send("GET", "/v1/catalog");
    expect(catalog.statusCode).toBe(200);
    expect(catalog.json()).toEqual({
      interests: expect.arrayContaining(["cricket"]), languages: expect.arrayContaining(["en"]),
    });
    expect((await send("GET", `/v1/profiles/${unset.accountId}`, a)).json()).toEqual({ error: "not_found" });
    for (const invalid of [
      { interests: [], languages: ["en"], accountId: a.accountId },
      { interests: [], languages: ["en"], handle: a.handle },
      { interests: [], languages: [] },
      { interests: Array.from({ length: 11 }, () => "chess"), languages: ["en"] },
      { interests: [], languages: Array.from({ length: 6 }, () => "en") },
    ]) expect((await send("PUT", "/v1/me/profile", a, invalid)).json()).toEqual({ error: "invalid_request" });
    expect((await profile(a, ["dm-me-on-telegram-at-janedoe"], ["en"])).statusCode).toBe(400);
    expect((await profile(a, ["cricket"], ["zzz"])).statusCode).toBe(400);
    for (const account of [a, b, c]) expect((await profile(account, ["cricket"], ["en"])).statusCode).toBe(200);
    expect((await block(a, b)).statusCode).toBe(204);
    expect((await block(c, a)).statusCode).toBe(204);
    expect((await send("GET", `/v1/profiles/${b.accountId}`, a)).statusCode).toBe(404);
    expect((await send("GET", "/v1/discovery", a)).statusCode).toBe(400);
    expect((await send("GET", "/v1/discovery?languages=en&next=true", a)).statusCode).toBe(400);
    const filtered = await send("GET", "/v1/discovery?interests=cricket&languages=en&languages=ur", a);
    expect(DiscoveryPage.parse(filtered.json()).items.every((row) => row.interests.includes("cricket"))).toBe(true);
    const spanishOnly = await user();
    expect((await profile(spanishOnly, ["cricket"], ["es"])).statusCode).toBe(200);
    const multiFiltered = await send("GET", "/v1/discovery?interests=cricket&interests=chess&languages=en&languages=ur&limit=20", a);
    expect(multiFiltered.statusCode).toBe(200);
    const multiItems = DiscoveryPage.parse(multiFiltered.json()).items;
    expect(multiItems.length).toBeGreaterThan(0);
    expect(multiItems.every((row) =>
      row.interests.some((i) => i === "cricket" || i === "chess") &&
      row.languages.some((l) => l === "en" || l === "ur"))).toBe(true);
    expect(multiItems.some((row) => row.interests.includes("cricket"))).toBe(true);
    expect(multiItems.some((row) => row.interests.includes("chess"))).toBe(true);
    expect(multiItems.map((row) => row.accountId)).not.toContain(spanishOnly.accountId);
    const commaJoined = await send("GET", "/v1/discovery?interests=cricket%2Cchess&languages=en%2Cur&limit=20", a);
    expect(commaJoined.statusCode).toBe(400);
    expect(commaJoined.json()).toEqual({ error: "invalid_request" });
    const first = DiscoveryPage.parse((await send("GET", "/v1/discovery?languages=en&limit=7", a)).json());
    expect(first.items).toHaveLength(7);
    expect(first.nextCursor).toBeTruthy();
    const second = DiscoveryPage.parse((await send("GET", `/v1/discovery?languages=en&cursor=${first.nextCursor}`, a)).json());
    expect(second.items.every((row) => row.accountId > first.items.at(-1)!.accountId)).toBe(true);
    const all = DiscoveryPage.parse((await send("GET", "/v1/discovery?languages=en&limit=50", a)).json());
    expect(all.items.filter((row) => row.handle.startsWith("chai_moth_"))).toHaveLength(32);
    for (const ignored of [a, b, c, unset]) expect(all.items.map((row) => row.accountId)).not.toContain(ignored.accountId);
  });

  it("offers Chinese (zh), saves it on a profile and finds that person by it", async () => {
    const viewer = await user();
    const speaker = await user();
    expect((await send("GET", "/v1/catalog")).json<{ languages: string[] }>().languages).toContain("zh");
    expect((await profile(speaker, ["chess"], ["zh"])).statusCode).toBe(200);
    expect((await send("GET", "/v1/me/profile", speaker)).json()).toMatchObject({ languages: ["zh"] });
    const found = await send("GET", "/v1/discovery?languages=zh&limit=50", viewer);
    expect(DiscoveryPage.parse(found.json()).items.map((row) => row.accountId)).toContain(speaker.accountId);
  });

  it("authenticates discovery cursors against the viewer, filters and position", async () => {
    await seedProfiles(db.pool);
    const [a, b] = await Promise.all([user(), user()]);
    const first = DiscoveryPage.parse((await send("GET", "/v1/discovery?languages=en&languages=ur&limit=1", a)).json());
    const cursor = first.nextCursor!;
    const sameFilters = `/v1/discovery?languages=ur&languages=en&languages=en&cursor=${cursor}`;
    expect((await send("GET", sameFilters, a)).statusCode).toBe(200);
    const changed = `${cursor[0] === "A" ? "B" : "A"}${cursor.slice(1)}`;
    for (const result of [
      await send("GET", sameFilters, b),
      await send("GET", `/v1/discovery?languages=en&cursor=${cursor}`, a),
      await send("GET", `/v1/discovery?languages=en&languages=ur&cursor=${changed}`, a),
      await send("GET", `/v1/discovery?languages=en&cursor=${newOpaqueId("acct")}`, a),
    ]) {
      expect(result.statusCode).toBe(400);
      expect(result.json()).toEqual({ error: "invalid_request" });
    }
  });

  it("validates fixed intros and transitions requests with participant roles, expiry and pair uniqueness", async () => {
    const [a, b, c] = await Promise.all([user(), user(), user()]);
    const fake = "dm-me-on-telegram-at-janedoe";
    await db.pool.query("UPDATE accounts SET interests = ARRAY[$2], profile_set = true WHERE id = $1", [a.accountId, fake]);
    for (const body of [
      { introPromptId: "shared_interest", introInterest: fake },
      { introPromptId: "shared_interest", introInterest: "cricket" },
      { introPromptId: "new_here", text: "hello" },
    ]) expect((await send("POST", "/v1/friend-requests", a, { to: b.accountId, ...body })).statusCode).toBe(400);
    expect((await profile(a, ["cricket"], ["en"])).statusCode).toBe(200);
    const incoming = await send("POST", "/v1/friend-requests", a, {
      to: b.accountId, introPromptId: "shared_interest", introInterest: "cricket",
    });
    const first = FriendRequest.parse(incoming.json());
    expect(first.introInterest).toBe("cricket");
    expect(Date.parse(first.expiresAt) - Date.parse(first.createdAt)).toBe(14 * DAY_MS);
    expect((await chat(a, newOpaqueId("fshp"))).statusCode).toBe(404);
    expect((await requestAction(first, c, "accept")).statusCode).toBe(404);
    expect((await requestAction(first, a, "accept")).statusCode).toBe(404);
    expect((await requestAction(first, b, "decline")).json()).toMatchObject({ status: "declined" });
    const second = await requestFriend(a, b);
    expect((await requestAction(second, b, "cancel")).statusCode).toBe(404);
    expect((await requestAction(second, a, "cancel")).json()).toMatchObject({ status: "cancelled" });
    const third = await requestFriend(a, b);
    await db.pool.query("UPDATE friend_requests SET expires_at = clock_timestamp() WHERE id = $1", [third.id]);
    expect((await requestAction(third, b, "accept")).statusCode).toBe(409);
    expect((await send("GET", "/v1/friend-requests", a)).json<{ items: FriendRequest[] }>().items).toContainEqual(expect.objectContaining({
      id: third.id, status: "expired",
    }));
    const crossed = await Promise.all([[a, b], [b, a]].map(([from, to]) =>
      send("POST", "/v1/friend-requests", from, { to: to!.accountId, introPromptId: "new_here" })));
    expect(crossed.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    await expect.poll(() => standard).toContainEqual(expect.objectContaining({ payload: { kind: "friend.request.received" } }));
  });

  it("rejects shared write objects whose body IDs differ from the path", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const pending = await requestFriend(a, b);
    const requestMismatch = await send("POST", `/v1/friend-requests/${pending.id}/actions`, b,
      { requestId: newOpaqueId("freq"), action: "accept" });
    expect((await requestAction(pending, b, "accept")).statusCode).toBe(200);
    const { items } = (await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>();
    const id = items[0]!.id;
    const other = newOpaqueId("fshp");
    const results = await Promise.all([
      send("POST", messagePath(id), a, { friendshipId: other, text: "hello" }),
      send("PUT", consentPath(id), a, { friendshipId: other, enabled: true }),
      send("POST", `/v1/calls/${newOpaqueId("call")}/actions`, a, { callId: newOpaqueId("call"), action: "end" }),
      send("POST", `/v1/calls/${newOpaqueId("call")}/token`, a, { callId: newOpaqueId("call") }),
    ]);
    for (const result of [requestMismatch, ...results]) {
      expect(result.statusCode).toBe(400);
      expect(result.json()).toEqual({ error: "invalid_request" });
    }
  });

  it("returns capped list envelopes and the latest 200 messages oldest first", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await friends(a, b);
    const messageIds = Array.from({ length: 202 }, () => newOpaqueId("msg"));
    await db.pool.query(`
      INSERT INTO messages (id, friendship_id, sender, text, sent_at)
      SELECT id, $1, $2, 'hello', TIMESTAMPTZ '2026-01-01' + position * interval '1 millisecond'
      FROM unnest($3::text[]) WITH ORDINALITY AS ids(id, position)
    `, [id, a.accountId, messageIds]);
    const history = (await send("GET", messagePath(id), a)).json<{ items: ChatMessage[] }>();
    expect(history.items.map((message) => message.id)).toEqual(messageIds.slice(2));

    const requests = Array.from({ length: 202 }, () => newOpaqueId("freq"));
    await db.pool.query(`
      INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at)
      SELECT id, CASE WHEN position % 2 = 0 THEN $1::text ELSE $2::text END,
                 CASE WHEN position % 2 = 0 THEN $2 ELSE $1 END, 'new_here', 'declined',
                 TIMESTAMPTZ '2040-01-01' + position * interval '1 millisecond', TIMESTAMPTZ '2041-01-01'
      FROM unnest($3::text[]) WITH ORDINALITY AS ids(id, position)
    `, [a.accountId, b.accountId, requests]);
    const list = (await send("GET", "/v1/friend-requests", a)).json<{ items: FriendRequest[] }>();
    expect(list.items.map((request) => request.id)).toEqual(requests.slice(2).reverse());
    expect(new Set(list.items.map((request) => request.to))).toEqual(new Set([a.accountId, b.accountId]));

    const accounts = Array.from({ length: 201 }, () => newOpaqueId("acct"));
    await db.pool.query(`
      INSERT INTO accounts (id, handle, terms_version, declared_adult)
      SELECT id, 'fern_grove_' || position, '2026-12-16', true
      FROM unnest($1::text[]) WITH ORDINALITY AS ids(id, position)
    `, [accounts]);
    await db.pool.query(`
      INSERT INTO friendships (id, account_a, account_b, since)
      SELECT id, least($1::text COLLATE "C", friend), greatest($1::text COLLATE "C", friend), clock_timestamp()
      FROM unnest($2::text[], $3::text[]) AS pairs(id, friend)
    `, [a.accountId, accounts.map(() => newOpaqueId("fshp")), accounts]);
    expect((await send("GET", "/v1/friendships", a)).json<{ items: Friendship[] }>().items).toHaveLength(200);
  });

  it("warms exactly once, keeps individual toggles private and allows friend chat with contact details", async () => {
    const [a, b, c] = await Promise.all([user(), user(), user()]);
    const [wa, wb, wc] = await Promise.all([watch(a), watch(b), watch(c)]);
    const id = await friends(a, b);
    expect((await toggle(a, id, true)).json()).toEqual({ error: "not_warmed_up" });
    expect((await ring(a, id)).json()).toEqual({ error: "not_warmed_up" });
    expect((await chat(c, id)).statusCode).toBe(404);
    const contact = "My email is me@example.com and phone is +1 555 123 4567";
    const sent = ChatMessage.parse((await chat(a, id, contact)).json());
    expect(sent.text).toBe(contact);
    await expect.poll(() => wb.events.some((event) => event.type === "chat.message" && event.message.id === sent.id)).toBe(true);
    // The push is its own queued job, run after the socket job for the same account and after an eligibility query,
    // so the socket event above does not imply it has been captured yet (M1 delivery model: async, best-effort).
    await expect.poll(() => standard, { timeout: 3_000 })
      .toContainEqual({ account: b.accountId, payload: { kind: "chat.message", friendshipId: id } });
    await Promise.all(Array.from({ length: 3 }, () => chat(a, id)));
    await Promise.all(Array.from({ length: 4 }, () => chat(b, id)));
    expect((await send("GET", consentPath(id), a)).json()).toEqual({ friendshipId: id, warmedUp: false, mine: false, mutual: false });
    const lastMessages = await Promise.all([chat(a, id), chat(b, id)]);
    expect(lastMessages.map((response) => response.statusCode)).toEqual([201, 201]);
    await expect.poll(() => wb.events.filter((event) => event.type === "consent.updated")).toHaveLength(1);
    await expect.poll(() => wa.events.filter((event) => event.type === "consent.updated")).toHaveLength(1);
    expect(wb.events.find((event) => event.type === "consent.updated")).toMatchObject({
      state: { friendshipId: id, warmedUp: true, mine: false, mutual: false },
    });
    await db.pool.query("DELETE FROM messages WHERE friendship_id = $1", [id]);
    expect((await send("GET", consentPath(id), a)).json()).toMatchObject({ warmedUp: true });
    expect((await toggle(a, id, true)).json()).toEqual({ friendshipId: id, warmedUp: true, mine: true, mutual: false });
    expect((await send("GET", consentPath(id), b)).json()).toMatchObject({ mine: false, mutual: false });
    expect(wb.events.filter((event) => event.type === "consent.updated")).toHaveLength(1);
    expect((await toggle(b, id, true)).json()).toMatchObject({ mutual: true });
    await expect.poll(() => wb.events.filter((event) => event.type === "consent.updated")).toHaveLength(2);
    await expect.poll(() => wa.events.filter((event) => event.type === "consent.updated")).toHaveLength(3);
    await toggle(b, id, true);
    await toggle(b, id, false);
    await expect.poll(() => wb.events.filter((event) => event.type === "consent.updated")).toHaveLength(4);
    expect(wa.events.filter((event) => event.type === "consent.updated")).toHaveLength(3);
    expect((await send("GET", consentPath(id), a)).json()).toMatchObject({ mine: true, mutual: false });
    await expect.poll(() => standard).toContainEqual({ account: a.accountId, payload: { kind: "consent.mutual", friendshipId: id } });
    expect(wc.events).toEqual([]);
    expect(voip.some((event) => event.payload.friendshipId === id)).toBe(false);
    const noLeak = JSON.stringify([...wa.events, ...wb.events]);
    expect(noLeak).not.toMatch(/messagesFrom|theirEnabled|friendEnabled/);
    for (const watch of [wa, wb, wc]) watch.socket.close();
  });

  it("enforces global call settings and only rings the eligible callee with a live window", async () => {
    const [a, b, c] = await Promise.all([user(), user(), user()]);
    const [wa, wb, wc] = await Promise.all([watch(a), watch(b), watch(c)]);
    const id = await callEnabled(a, b);
    await send("PUT", "/v1/me/call-settings", b, { receiveCalls: false, quietHours: null });
    expect((await ring(a, id)).json()).toEqual({ error: "receiving_off" });
    const now = new Date();
    const min = now.getUTCHours() * 60 + now.getUTCMinutes();
    const quietHours = { startUtcMinute: (min + 1438) % 1440, endUtcMinute: (min + 2) % 1440 };
    expect((await send("PUT", "/v1/me/call-settings", b, { receiveCalls: true, quietHours })).json())
      .toEqual({ receiveCalls: true, quietHours, revision: 3 });
    expect((await ring(a, id)).json()).toEqual({ error: "quiet_hours" });
    expect(voip.some((event) => event.payload.friendshipId === id)).toBe(false);
    await send("PUT", "/v1/me/call-settings", b, { receiveCalls: true, quietHours: null });
    const call = await registeredCall(a, id);
    expect(Date.parse(call.ringExpiresAt) - Date.parse(call.createdAt)).toBe(2000);
    await expect.poll(() => wb.events.filter((event) => event.type === "call.ringing")).toHaveLength(1);
    await expect.poll(() => voip).toContainEqual({ account: b.accountId, payload: {
      kind: "call.ringing", callId: call.id, friendshipId: id, callerHandle: a.handle, ringExpiresAt: call.ringExpiresAt,
    } });
    expect(wa.events.filter((event) => event.type === "call.ringing")).toEqual([]);
    expect(wc.events).toEqual([]);
    expect((await action(a, call.id, "accept")).statusCode).toBe(404);
    expect((await action(b, call.id, "cancel")).statusCode).toBe(404);
    expect((await action(b, call.id, "decline")).json()).toMatchObject({ state: "declined" });
    expect((await token(a, call.id)).json()).toEqual({ error: "not_accepted" });
    for (const watch of [wa, wb, wc]) watch.socket.close();
  });

  it("mints audio-only LiveKit JWTs solely for accepted participants and refuses blocks symmetrically", async () => {
    for (const reverse of [false, true]) {
      const [a, b, c] = await Promise.all([user(), user(), user()]);
      const [wa, wb, wc] = await Promise.all([watch(a), watch(b), watch(c)]);
      const id = await callEnabled(a, b);
      const call = await registeredCall(a, id);
      for (const id of [call.id, newOpaqueId("call")]) {
        const denied = await token(c, id);
        expect(denied.statusCode).toBe(404);
        expect(denied.json()).toEqual({ error: "not_found" });
      }
      expect((await token(a, call.id)).json()).toEqual({ error: "not_accepted" });
      expect((await action(b, call.id, "accept")).json()).toMatchObject({ state: "accepted" });
      async function claims(user: User, callId: string) {
        const result = await token(user, callId);
        expect(result.statusCode).toBe(200);
        expect(result.headers["cache-control"]).toBe("no-store");
        const response = result.json<{ token: string; serverUrl: string; expiresAt: string }>();
        expect(response.serverUrl).toBe("ws://localhost:7880");
        const payload = JSON.parse(Buffer.from(response.token.split(".")[1]!, "base64url").toString("utf8"));
        expect(payload).toMatchObject({
          sub: expect.stringMatching(/^cp_/), name: user.handle,
          video: { roomJoin: true, room: callId, canPublish: true, canPublishData: false, canSubscribe: true,
            canPublishSources: ["microphone"], canUpdateOwnMetadata: false },
        });
        expect(response.expiresAt).toBe(new Date(payload.exp * 1000).toISOString());
        expect(payload.exp - Math.floor(Date.now() / 1000)).toBeLessThanOrEqual(60);
        expect(Object.keys(payload).sort()).toEqual(["exp", "iss", "name", "nbf", "sub", "video"]);
        expect(JSON.stringify(payload)).not.toMatch(/acct_|metadata|attributes|(?:\d{1,3}\.){3}\d{1,3}|device|location/);
        return payload.sub as string;
      }

      const aliceIdentity = await claims(a, call.id);
      expect(await claims(a, call.id)).toBe(aliceIdentity);
      expect(await claims(b, call.id)).not.toBe(aliceIdentity);
      expect((await action(a, call.id, "end")).json()).toMatchObject({ state: "ended" });
      expect((await token(a, call.id)).json()).toEqual({ error: "not_accepted" });
      const next = await registeredCall(a, id);
      expect((await action(b, next.id, "accept")).statusCode).toBe(200);
      expect(await claims(a, next.id)).not.toBe(aliceIdentity);
      await toggle(a, id, false);
      await expectRefusedToken(b, next.id, "no_mutual_consent");
      await toggle(a, id, true);
      const [blocker, blocked] = reverse ? [b, a] : [a, b];
      expect((await block(blocker, blocked)).statusCode).toBe(204);
      // The block ended the call, so it is refused as any ended call, before anything about the two is read.
      await expectRefusedToken(a, next.id, "not_accepted");
      await expectRefusedToken(b, next.id, "not_accepted");
      expect((await chat(a, id)).statusCode).toBe(404);
      expect((await send("GET", messagePath(id), b)).statusCode).toBe(404);
      expect((await send("POST", "/v1/friend-requests", blocked, {
        to: blocker.accountId, introPromptId: "new_here",
      })).statusCode).toBe(404);
      const blockerWatch = reverse ? wb : wa;
      const otherWatch = reverse ? wa : wb;
      await expect.poll(() => blockerWatch.events.filter((event) => event.type === "block.applied")).toHaveLength(1);
      await expect.poll(() => otherWatch.events.some((event) =>
        event.type === "call.ended" && event.callId === next.id && event.reason === "hangup")).toBe(true);
      expect(otherWatch.events.filter((event) => event.type === "block.applied")).toEqual([]);
      expect(wc.events).toEqual([]);
      expect(roomsDeleted).toContain(next.id);
      const consents = await db.pool.query("SELECT 1 FROM consents WHERE friendship_id = $1", [id]);
      expect(consents.rowCount).toBe(0);
      for (const watch of [wa, wb, wc]) watch.socket.close();
    }
  });

  it("expires rings on request even with maintenance disabled, and never expires accepted calls", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    const cancelled = await registeredCall(a, id);
    expect((await action(a, cancelled.id, "cancel")).json()).toMatchObject({ state: "cancelled" });
    expect((await token(b, cancelled.id)).json()).toEqual({ error: "not_accepted" });
    const expired = await registeredCall(a, id);
    const wait = Date.parse(expired.ringExpiresAt) - Date.now() + 30;
    await new Promise((resolve) => setTimeout(resolve, wait));
    expect((await action(b, expired.id, "accept")).json()).toEqual({ error: "ring_expired" });
    expect((await token(b, expired.id)).json()).toEqual({ error: "ring_expired" });
    expect((await send("GET", `/v1/calls/${expired.id}`, a)).json()).toMatchObject({ state: "expired" });

    const next = await registeredCall(a, id);
    expect((await action(b, next.id, "accept")).statusCode).toBe(200);
    await db.pool.query(`UPDATE calls SET created_at = created_at - interval '5 seconds',
      ring_expires_at = ring_expires_at - interval '5 seconds' WHERE id = $1`, [next.id]);
    expect((await token(b, next.id)).statusCode).toBe(200);
  });

  it("serializes concurrent rings and rejects every mint after a concurrent block commits", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    const rings = await Promise.all([ring(a, id), ring(b, id)]);
    expect(rings.map((response) => response.statusCode).sort()).toEqual([201, 409]);
    const call = Call.parse(rings.find((response) => response.statusCode === 201)!.json());
    const callee = call.callee === a.accountId ? a : b;
    expect((await action(callee, call.id, "accept")).statusCode).toBe(200);

    logged.skip();
    const [mint, blocked] = await Promise.all([token(a, call.id), block(b, a)]);
    expect(blocked.statusCode).toBe(204);
    // A mint can win the pair lock before the block. An operation started after the block cannot win it.
    expect([200, 403]).toContain(mint.statusCode);
    if (mint.statusCode === 403) {
      expect(mint.json()).toEqual({ error: "not_accepted" });
      expect(await logged.refusals()).toEqual(["not_accepted"]);
    }
    await expectRefusedToken(a, call.id, "not_accepted");
    expect((await send("GET", `/v1/calls/${call.id}`, b)).json()).toMatchObject({ state: "ended" });
  });

  it("refuses tokens for old accepted calls and allows the pair to ring again", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    const call = await registeredCall(a, id);
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    await db.pool.query(`UPDATE calls SET created_at = created_at - interval '3 days',
      ring_expires_at = ring_expires_at - interval '3 days',
      accepted_at = accepted_at - interval '3 days' WHERE id = $1`, [call.id]);
    const denied = await token(a, call.id);
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toEqual({ error: "not_accepted" });
    const next = await registeredCall(a, id);
    expect(next.id).not.toBe(call.id);
    expect((await send("GET", `/v1/calls/${call.id}`, b)).json()).toMatchObject({ state: "ended" });
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    expect((await action(b, next.id, "accept")).statusCode).toBe(200);
    await db.pool.query("UPDATE calls SET accepted_at = clock_timestamp() - interval '3 days' WHERE id = $1", [next.id]);
    expect((await registeredCall(a, id)).id).not.toBe(next.id);
    expect((await send("GET", `/v1/calls/${next.id}`, b)).json()).toMatchObject({ state: "ended" });
  });

  it("persists an accepted call while provisioning is unavailable and withholds tokens until retry succeeds", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    failRoomOpen.add(call.id);
    try {
      expect((await action(b, call.id, "accept")).statusCode).toBe(503);
      const { rows } = await db.pool.query("SELECT state, room_ready_at FROM calls WHERE id = $1", [call.id]);
      expect(rows).toEqual([{ state: "accepted", room_ready_at: null }]);
      expect((await token(a, call.id)).statusCode).toBe(503);
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    } finally {
      failRoomOpen.delete(call.id);
    }
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    expect((await token(a, call.id)).statusCode).toBe(200);
  });

  it("recovers accept, re-ring and end after CreateRoom gets connection refused", async () => {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as { port: number };
    await new Promise<void>((resolve) => server.close(() => resolve()));
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const id = await callEnabled(a, b);
    const call = await registeredCall(a, id);
    const upstream = globalThis.fetch;
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation((input, options) =>
      upstream(String(input).endsWith("/CreateRoom") ? `http://127.0.0.1:${address.port}/CreateRoom` : input, options));
    try {
      expect((await action(b, call.id, "accept")).statusCode).toBe(503);
    } finally {
      fault.mockRestore();
    }
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const next = await registeredCall(a, id);
    expect((await action(b, next.id, "accept")).statusCode).toBe(200);
    expect((await action(b, next.id, "end")).statusCode).toBe(200);
  });

  it("replaces an empty accepted call before ringing the pair again", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    const call = await registeredCall(a, id);
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    expect(await liveKit.listParticipants(call.id)).toHaveLength(0);
    expect((await registeredCall(a, id)).id).not.toBe(call.id);
    expect((await send("GET", `/v1/calls/${call.id}`, a)).json()).toMatchObject({ state: "ended" });
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
  });

  it.each(["block", "end"] as const)("disconnects both LiveKit participants and rejects old tokens after %s", async (operation) => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    const call = await registeredCall(a, id);
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    expect(await liveKit.listRooms([call.id])).toHaveLength(1);
    const credentials = await Promise.all([a, b].map(async (user) => {
      const response = await token(user, call.id);
      expect(response.statusCode).toBe(200);
      return response.json<{ token: string; expiresAt: string }>();
    }));
    const joined = await Promise.all(credentials.map(({ token }) => join(token)));
    try {
      expect(joined.every((socket) => socket !== null)).toBe(true);
      await expect.poll(async () => (await liveKit.listParticipants(call.id)).length).toBe(2);
      const result = operation === "block" ? await block(a, b) : await action(a, call.id, "end");
      expect(result.statusCode).toBe(operation === "block" ? 204 : 200);
      await expect.poll(() => joined.every((socket) => socket?.destroyed)).toBe(true);
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
      for (const credential of credentials) {
        expect(Date.parse(credential.expiresAt)).toBeGreaterThan(Date.now());
        const replay = await join(credential.token);
        replay?.destroy();
        expect(replay === null).toBe(true);
      }
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    } finally {
      for (const socket of joined) socket?.destroy();
    }
  }, 15_000);

  it("persists failed media cleanup and retries it after the block commits", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    failRoomClose.add(call.id);
    try {
      expect((await block(a, b)).statusCode).toBe(204);
      expect((await token(b, call.id)).statusCode).toBe(403);
      const { rows } = await db.pool.query("SELECT attempts FROM room_cleanup WHERE call_id = $1", [call.id]);
      expect(rows).toEqual([{ attempts: 1 }]);
    } finally {
      failRoomClose.delete(call.id);
    }
    await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
    await retryRoomCleanup({ ...db, media, warnRoomCleanup: () => undefined });
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    expect((await db.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [call.id])).rowCount).toBe(0);
    expect((await block(a, b)).statusCode).toBe(204);
  });

  it.each(["block", "end"] as const)("retains ambiguous HTTP 404 cleanup and refuses LiveKit replay after %s", async (operation) => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const { token: jwt, expiresAt } = (await token(b, call.id)).json<{ token: string; expiresAt: string }>();
    const connected = await join(jwt);
    try {
      expect(connected).not.toBeNull();
      const realFetch = globalThis.fetch;
      const fault = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
        const response = await realFetch(input, options);
        if (!String(input).endsWith("/DeleteRoom")) return response;
        // LiveKit deleted the room, but an intermediary replaced the acknowledgement.
        await response.body?.cancel();
        return new Response('{"code":"bad_route","msg":"route missing"}', { status: 404 });
      });
      try {
        const reply = operation === "block" ? await block(a, b) : await action(a, call.id, "end");
        expect(reply.statusCode).toBe(operation === "block" ? 204 : 503);
        if (operation === "end") expect(reply.json()).toEqual({ error: "internal" });
      } finally {
        fault.mockRestore();
      }
      expect((await db.pool.query("SELECT attempts FROM room_cleanup WHERE call_id = $1", [call.id])).rows)
        .toEqual([{ attempts: 1 }]);
      expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
      const replay = await join(jwt);
      replay?.destroy();
      expect(replay).toBeNull();
      await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
      await retryRoomCleanup({ ...db, media, warnRoomCleanup: () => undefined });
      expect((await db.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [call.id])).rowCount).toBe(0);
    } finally {
      connected?.destroy();
    }
  });

  it.each([404, 502])("retries cleanup after a control-plane outage returning %s", async (status) => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const { token: jwt } = (await token(b, call.id)).json<{ token: string }>();
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation(async () =>
      new Response('{"msg":"unrelated failure"}', { status }));
    try {
      expect((await block(a, b)).statusCode).toBe(204);
      expect((await db.pool.query("SELECT attempts FROM room_cleanup WHERE call_id = $1", [call.id])).rows)
        .toEqual([{ attempts: 1 }]);
    } finally {
      fault.mockRestore();
    }
    expect((await token(a, call.id)).statusCode).toBe(403);
    expect(await liveKit.listRooms([call.id])).toHaveLength(1);
    await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
    await retryRoomCleanup({ ...db, media, warnRoomCleanup: () => undefined });
    const replay = await join(jwt);
    replay?.destroy();
    expect(replay).toBeNull();
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
  });

  it("treats an unrelated LiveKit occupancy 404 as unavailable", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const friendship = await callEnabled(a, b);
    const call = await registeredCall(a, friendship);
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response('{"msg":"route missing"}', { status: 404 }));
    try {
      expect((await ring(a, friendship)).statusCode).toBe(503);
    } finally {
      fault.mockRestore();
    }
    expect((await send("GET", `/v1/calls/${call.id}`, a)).json()).toMatchObject({ state: "accepted" });
  });

  function holdCreateRoom() {
    const upstream = globalThis.fetch;
    const held: Array<() => Promise<Response>> = [];
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      if (!String(input).endsWith("/CreateRoom")) return upstream(input, options);
      held.push(() => upstream(input, { ...options, signal: null }));
      return new Response('{"msg":"upstream timeout"}', { status: 504 });
    });
    return { held, restore: () => fault.mockRestore() };
  }

  async function retryCleanupNow(callId: string) {
    await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [callId]);
    await retryRoomCleanup({ ...db, media, warnRoomCleanup: () => undefined });
  }

  async function cleanupRows(callId: string) {
    return (await db.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId])).rowCount;
  }

  it("keeps an intermediary 503 that never forwarded CreateRoom fenced past the old settle time until an operator releases it", async () => {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const friendship = await callEnabled(a, b);
    const call = await registeredCall(a, friendship);
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const regularTtl = db.config.LIVEKIT_TOKEN_TTL_SECONDS;
    db.config.LIVEKIT_TOKEN_TTL_SECONDS = 3;
    const minted = await token(b, call.id).finally(() => { db.config.LIVEKIT_TOKEN_TTL_SECONDS = regularTtl; });
    expect(minted.statusCode).toBe(200);
    const { token: jwt, expiresAt } = minted.json<{ token: string; expiresAt: string }>();
    await liveKit.deleteRoom(call.id);
    const upstream = globalThis.fetch;
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation((input, options) =>
      String(input).endsWith("/CreateRoom")
        ? Promise.resolve(new Response('{"msg":"not forwarded"}', { status: 503 })) : upstream(input, options));
    try {
      expect((await token(a, call.id)).statusCode).toBe(503);
      expect((await action(a, call.id, "end")).statusCode).toBe(503);
    } finally {
      fault.mockRestore();
    }
    expect(await cleanupRows(call.id)).toBe(1);
    // No timer settles it: the old settle time passes and the record stays.
    await waitPast(new Date(Date.parse(expiresAt) + 5000));
    await retryCleanupNow(call.id);
    expect(await cleanupRows(call.id)).toBe(1);
    expect(await provisioningStates(call.id)).toEqual([{ state: "ambiguous" }]);
    expect((await action(a, call.id, "end")).statusCode).toBe(503);
    // The documented operator release (README "Operator recovery").
    await db.pool.query(OPERATOR_RELEASE, [call.id, (await db.pool.query<{ nonce: string }>(
      "SELECT nonce FROM room_provisioning WHERE call_id = $1", [call.id])).rows[0]!.nonce]);
    await retryCleanupNow(call.id);
    const replay = await join(jwt);
    replay?.destroy();
    expect(replay).toBeNull();
    expect(await cleanupRows(call.id)).toBe(0);
    expect(await provisioningStates(call.id)).toEqual([]);
    expect((await action(a, call.id, "end")).statusCode).toBe(200);
  }, 12_000);

  async function provisioningStates(callId: string) {
    return (await db.pool.query<{ state: string }>("SELECT state FROM room_provisioning WHERE call_id = $1", [callId])).rows;
  }

  // A real HTTP hop in front of CreateRoom only. It records the request, answers with an error (or a redirect
  // to a refusing port) and lets a test forward the original request once, later, as a late intermediary would.
  async function hop(mode: "redirect" | "unavailable") {
    const refusing = createServer();
    await new Promise<void>((resolve) => refusing.listen(0, "127.0.0.1", resolve));
    const refusedPort = (refusing.address() as { port: number }).port;
    await new Promise<void>((resolve) => refusing.close(() => resolve()));
    const held: Array<() => Promise<Response>> = [];
    const upstream = db.config.LIVEKIT_URL.replace(/^ws/, "http");
    const server = createHttpServer((incoming, outgoing) => {
      const chunks: Buffer[] = [];
      incoming.on("data", (chunk: Buffer) => chunks.push(chunk));
      incoming.on("end", () => {
        const body = Buffer.concat(chunks);
        held.push(() => fetch(new URL(incoming.url ?? "/", upstream), { method: "POST", body, headers: {
          authorization: String(incoming.headers.authorization), "content-type": String(incoming.headers["content-type"]),
        } }));
        if (mode === "redirect") outgoing.writeHead(307, { location: `http://127.0.0.1:${refusedPort}/unavailable` });
        else outgoing.writeHead(503, { "content-type": "application/json" });
        outgoing.end('{"msg":"intermediary"}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    return {
      held,
      url: `ws://127.0.0.1:${(server.address() as { port: number }).port}`,
      close() {
        server.closeAllConnections();
        server.close();
      },
    };
  }

  // The same hop, wired in front of this process's CreateRoom.
  async function intermediary(mode: "redirect" | "unavailable") {
    const proxy = await hop(mode);
    const direct = media.open;
    media.open = liveKitMedia({ ...db.config, LIVEKIT_URL: proxy.url }).open;
    return { held: proxy.held, restore() { media.open = direct; proxy.close(); } };
  }

  async function forwardHeld(proxy: { held: Array<() => Promise<Response>> }) {
    expect(proxy.held).toHaveLength(1);
    const forwarded = await proxy.held[0]!();
    await forwarded.body?.cancel();
    expect(forwarded.status).toBe(200);
  }

  async function acceptedCallWithToken(ttlSeconds: number) {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const regular = db.config.LIVEKIT_TOKEN_TTL_SECONDS;
    db.config.LIVEKIT_TOKEN_TTL_SECONDS = ttlSeconds;
    const minted = await token(b, call.id).finally(() => { db.config.LIVEKIT_TOKEN_TTL_SECONDS = regular; });
    expect(minted.statusCode).toBe(200);
    const { token: jwt, expiresAt } = minted.json<{ token: string; expiresAt: string }>();
    await liveKit.deleteRoom(call.id);
    return { a, b, call, jwt, expiresAt };
  }

  // F-T-016-201 (Opus probe R3-P1, round 3; mutations M2 and M3 in the sender's re-read must fail it).
  const SEND_LOCK_TAKE = "SELECT pg_advisory_lock(hashtextextended('room_send:' || $1::text, 0))";
  const SEND_LOCK_DROP = "SELECT pg_advisory_unlock(hashtextextended('room_send:' || $1::text, 0))";
  const SEND_LOCK_WAITERS = `SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND NOT granted
    AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
    AND objsubid = 1 AND (classid::bigint << 32 | objid::bigint) = hashtextextended('room_send:' || $1::text, 0)`;

  it("F-T-016-201 (R3-P1): a sender delayed before the fence finds the record released and sends nothing", async () => {
    const { a, b, call } = await acceptedCallWithToken(60);
    const holder = await db.pool.connect();
    const opened = vi.spyOn(media, "open");
    let request: Promise<unknown> | undefined;
    try {
      // Hold the sender's lock so the reserved sender waits before its re-read (a late-starting sender).
      await holder.query(SEND_LOCK_TAKE, [call.id]);
      request = Promise.resolve(token(a, call.id));
      await expect.poll(async () => (await db.pool.query(SEND_LOCK_WAITERS, [call.id])).rowCount, { timeout: 4000 }).toBe(1);
      expect(await provisioningStates(call.id)).toEqual([{ state: "sending" }]);
      expect((await block(a, b)).statusCode).toBe(204);
      const nonce = (await db.pool.query("SELECT nonce FROM room_provisioning WHERE call_id = $1", [call.id])).rows[0].nonce;
      // The README release, taken before the sender gets the lock (same session, so the try-lock is re-entrant).
      await holder.query(OPERATOR_RELEASE, [call.id, nonce]);
      expect(await provisioningStates(call.id)).toEqual([{ state: "released" }]);
      await holder.query(SEND_LOCK_DROP, [call.id]);
      await request;
      await retryCleanupNow(call.id);
      const result = {
        opened: opened.mock.calls.filter(([id]) => id === call.id).length,
        cleanup: await cleanupRows(call.id), states: await provisioningStates(call.id),
        rooms: (await liveKit.listRooms([call.id])).length,
      };
      expect(result).toEqual({ opened: 0, cleanup: 0, states: [], rooms: 0 });
    } finally {
      await holder.query("SELECT pg_advisory_unlock_all()");
      holder.release();
      opened.mockRestore();
      await request;
      await media.close(call.id, []);
    }
  }, 12000);

  // ---- F-T-016-13: the operator procedure (README "Operator recovery"). The lock-taking release alone is not
  // proof that no sender is alive: Postgres can end the sender's session while the sender keeps running, which
  // frees the lock. The procedure therefore stops the backend, confirms it is down, and confirms that any
  // intermediary is drained, before the unchanged release SQL. Adapted from the Astra D-025 reproductions.
  async function sendLockHolders(callId: string) {
    return (await db.pool.query<{ pid: number }>(`SELECT pid FROM pg_locks
      WHERE locktype = 'advisory' AND granted AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
      AND (classid::bigint << 32 | objid::bigint) = hashtextextended('room_send:' || $1::text, 0)`, [callId])).rows;
  }

  async function reservedNonce(callId: string) {
    return (await db.pool.query<{ nonce: string }>(
      "SELECT nonce FROM room_reconciliation WHERE call_id = $1 AND provisioning_state IN ('sending', 'ambiguous')", [callId])).rows[0]?.nonce;
  }

  async function rooms(callId: string) {
    return (await liveKit.listRooms([callId])).length;
  }

  // A backend instance in its own process, stopped like an operator stops a service: kill it, wait for the exit,
  // then confirm the health endpoint no longer answers.
  async function backendProcess(env: Record<string, string>) {
    const backendDir = fileURLToPath(new URL("..", import.meta.url));
    const child = spawn(process.execPath, ["--import", "tsx", "src/test-sender-child.ts"], {
      cwd: backendDir, stdio: ["ignore", "pipe", "inherit"],
      env: { ...process.env, NODE_ENV: "test", CHILD_CONFIG: JSON.stringify(db.config), CHILD_REDIS_PREFIX: db.redisPrefix, ...env },
    });
    const lines: string[] = [];
    const exited = new Promise<void>((resolve) => child.once("exit", () => resolve()));
    child.stdout.on("data", (chunk: Buffer) => lines.push(...String(chunk).split("\n").filter(Boolean)));
    const line = (prefix: string) => expect.poll(() => lines.find((entry) => entry.startsWith(prefix)), { timeout: 20_000 }).toBeDefined();
    await line("LISTENING");
    const port = Number(lines.find((entry) => entry.startsWith("LISTENING"))!.split(" ")[1]);
    return {
      line,
      request: (path: string, user: User) => fetch(`http://127.0.0.1:${port}${path}`, {
        method: "POST", headers: { authorization: `Bearer ${user.sessionToken}` },
      }),
      async stopAndConfirmDown() {
        child.kill("SIGKILL");
        await exited;
        await expect(fetch(`http://127.0.0.1:${port}/health`)).rejects.toThrow();
      },
      cleanup() { child.kill("SIGKILL"); },
    };
  }

  // Sender alive, its Postgres session lost: the real lock disappears while the sender is still running and
  // will still send. This is the case the README forbids ("release while the backend runs"); the test pins the
  // unsafe outcome so the stop step has a stated reason.
  it("F-T-016-13: a lock-only release is unsafe while the sender is alive but its session was lost (the README forbids it)", async () => {
    const { a, b, call } = await acceptedCallWithToken(60);
    const original = media.open, paused = latch(), resume = latch();
    media.open = async (id, nonce) => { paused.resolve(); await resume.promise; return original(id, nonce); };
    const request = Promise.resolve(token(a, call.id));
    type Sender = PoolClient & { processID: number; connection: { stream: Duplex } };
    let sender: Sender | undefined;
    try {
      await paused.promise;
      expect((await block(a, b)).statusCode).toBe(204);
      await retryCleanupNow(call.id);
      const nonce = await reservedNonce(call.id);
      expect(nonce).toBeDefined();
      const holders = await sendLockHolders(call.id);
      expect(holders).toHaveLength(1);
      sender = (db.pool as unknown as { _clients: Sender[] })._clients.find((client) => client.processID === holders[0]!.pid);
      // Only this test's sender connection: Postgres ends the idle session, the client learns of it late.
      await sender!.query("SET idle_session_timeout = '250ms'");
      sender!.connection.stream.pause();
      await expect.poll(() => sendLockHolders(call.id), { timeout: 3000 }).toHaveLength(0);
      expect(await media.probe(call.id)).toBeNull();
      await db.pool.query(OPERATOR_RELEASE, [call.id, nonce]);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([0, []]);
      resume.resolve();
      await expect.poll(() => rooms(call.id), { timeout: 5000 }).toBe(1);
      sender!.on("error", () => undefined);
      sender!.connection.stream.resume();
      await request;
      await retryCleanupNow(call.id);
      // The orphan: a LiveKit room with no record and no cleanup left to close it.
      expect([await cleanupRows(call.id), await provisioningStates(call.id), await rooms(call.id)]).toEqual([0, [], 1]);
    } finally {
      sender?.on("error", () => undefined);
      sender?.connection.stream.resume();
      resume.resolve();
      await request;
      media.open = original;
      await media.close(call.id, []);
    }
  }, 15_000);

  // Same, for a request that reaches an intermediary after a point-in-time drained check: the sender is alive.
  it("F-T-016-13: a lock-only release is unsafe while the backend runs and an intermediary is only drained at one moment (the README forbids it)", async () => {
    const { a, b, call } = await acceptedCallWithToken(60);
    const proxy = await intermediary("unavailable");
    const original = media.open, paused = latch(), resume = latch();
    media.open = async (id, nonce) => { paused.resolve(); await resume.promise; return original(id, nonce); };
    const request = Promise.resolve(token(a, call.id));
    try {
      await paused.promise;
      expect((await block(a, b)).statusCode).toBe(204);
      await retryCleanupNow(call.id);
      const nonce = await reservedNonce(call.id);
      expect(nonce).toBeDefined();
      expect(proxy.held).toHaveLength(0); // the operator's check: the hop is drained now
      resume.resolve();
      await request; // the live sender reaches the hop and gets a 503; the hop now holds one request
      expect(proxy.held).toHaveLength(1);
      await db.pool.query(OPERATOR_RELEASE, [call.id, nonce]);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([0, []]);
      await forwardHeld(proxy);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id), await rooms(call.id)]).toEqual([0, [], 1]);
    } finally {
      resume.resolve();
      await request;
      proxy.restore();
      await media.close(call.id, []);
    }
  }, 15_000);

  // The procedure: stop the backend, confirm it is down, confirm the intermediary is drained, then release.
  it("F-T-016-13: with the backend stopped and confirmed down and the hop drained, the release leaves no room and no records", async () => {
    const { a, b, call } = await acceptedCallWithToken(60);
    const proxy = await hop("unavailable");
    const server = await backendProcess({ PAUSE_BEFORE_OPEN: "1", HOP_URL: proxy.url });
    try {
      const request = server.request(`/v1/calls/${call.id}/token`, a).catch(() => undefined);
      await server.line("OPENING");
      expect(await sendLockHolders(call.id)).toHaveLength(1);
      expect((await block(a, b)).statusCode).toBe(204);
      await retryCleanupNow(call.id);
      const nonce = await reservedNonce(call.id);
      expect(nonce).toBeDefined();
      await server.stopAndConfirmDown();
      await request;
      expect(proxy.held).toHaveLength(0); // the hop is drained: nothing ever reached it
      await expect.poll(() => sendLockHolders(call.id), { timeout: 5000 }).toHaveLength(0);
      await db.pool.query(OPERATOR_RELEASE, [call.id, nonce]);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([0, []]);
      // Nothing is left that could send: no room appears afterwards.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id), await rooms(call.id), proxy.held.length]).toEqual([0, [], 0, 0]);
    } finally {
      server.cleanup();
      proxy.close();
      await media.close(call.id, []);
    }
  }, 40_000);

  // Held-request variant: the backend sent CreateRoom through the hop before it was stopped, and the hop still
  // holds that request. Drained means the held request is delivered (or dropped) before the release.
  it("F-T-016-13: with the backend stopped and the hop's held request drained, the release leaves no room and no records", async () => {
    const { a, b, call } = await acceptedCallWithToken(60);
    const proxy = await hop("unavailable");
    const server = await backendProcess({ HOP_URL: proxy.url });
    try {
      expect((await server.request(`/v1/calls/${call.id}/token`, a)).status).toBe(503);
      expect(proxy.held).toHaveLength(1);
      expect((await block(a, b)).statusCode).toBe(204);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([1, [{ state: "ambiguous" }]]);
      const nonce = await reservedNonce(call.id);
      await server.stopAndConfirmDown();
      await forwardHeld(proxy); // drain: the hop delivers what it holds, before the release
      await expect.poll(() => sendLockHolders(call.id), { timeout: 5000 }).toHaveLength(0);
      await db.pool.query(OPERATOR_RELEASE, [call.id, nonce]);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id), await rooms(call.id)]).toEqual([0, [], 0]);
    } finally {
      server.cleanup();
      proxy.close();
      await media.close(call.id, []);
    }
  }, 40_000);

  it("F-T-016-12: an accepted call whose provisioning stays uncertain raises room_cleanup_stuck once", async () => {
    const {a,call}=await acceptedCallWithToken(60);
    const fault=holdCreateRoom();
    const logs:string[]=[];
    const restarted=buildApp({...db,config:{...db.config,ROOM_CLEANUP_ALERT_AGE_SECONDS:1,ROOM_CLEANUP_ALERT_ATTEMPTS:1},media,maintenance:true,log:s=>logs.push(s)});
    try {
      expect((await token(a,call.id)).statusCode).toBe(503);
      await db.pool.query("UPDATE room_provisioning SET started_at=now()-interval '1 day', updated_at=now()-interval '1 day' WHERE call_id=$1",[call.id]);
      await db.pool.query("UPDATE calls SET room_retry_at=now() WHERE id=$1",[call.id]);
      const probe=vi.spyOn(media,"probe");
      await restarted.ready();
      await expect.poll(()=>probe.mock.calls.filter(([id])=>id===call.id).length,{timeout:8000}).toBeGreaterThanOrEqual(2);
      probe.mockRestore();
      expect((await db.pool.query("SELECT call_state,provisioning_state FROM room_reconciliation WHERE call_id=$1",[call.id])).rows)
        .toEqual([{call_state:"accepted",provisioning_state:"ambiguous"}]);
      expect(logs.filter(line=>line.includes("room_cleanup_stuck"))).toHaveLength(1);
    } finally { fault.restore(); await restarted.close(); }
  },12000);

  it("F-T-016-13: reservation age alone cannot release a record whose sender has not drained",async()=>{
    const {a,b,call}=await acceptedCallWithToken(60);
    const original=media.open, paused=latch(), resume=latch();
    media.open=async(id,nonce)=>{ paused.resolve(); await resume.promise; return original(id,nonce); };
    const request=Promise.resolve(token(a,call.id));
    try {
      await paused.promise;
      expect((await block(a,b)).statusCode).toBe(204);
      await new Promise(r=>setTimeout(r,2200));
      await retryCleanupNow(call.id);
      const rows=await db.pool.query("SELECT nonce FROM room_reconciliation WHERE call_id=$1 AND provisioning_state='sending' AND updated_at < now()-interval '2 seconds' AND alerted",[call.id]);
      expect(rows.rowCount).toBe(1);
      expect(await media.probe(call.id)).toBeNull();
      // A reservation whose sender may still send cannot be released: the release SQL changes nothing.
      for(let i=0;i<2;i++) await db.pool.query(OPERATOR_RELEASE,[call.id,rows.rows[0].nonce]);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id),await provisioningStates(call.id)]).toEqual([1,[{state:"sending"}]]);
      resume.resolve();
      await request;
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id),await provisioningStates(call.id),(await liveKit.listRooms([call.id])).length]).toEqual([0,[],0]);
    } finally { resume.resolve(); await request; media.open=original; await media.close(call.id,[]); }
  },12000);

  it("F-T-016-13: an operator release of a retired accepted record retries once after restart",async()=>{
    const {a,call}=await acceptedCallWithToken(60);
    const fault=holdCreateRoom();
    try{expect((await token(a,call.id)).statusCode).toBe(503)}finally{fault.restore()}
    const nonce=(await db.pool.query("SELECT nonce FROM room_provisioning WHERE call_id=$1",[call.id])).rows[0].nonce;
    for(let i=0;i<2;i++)await db.pool.query(OPERATOR_RELEASE,[call.id,nonce]);
    const restarted=buildApp({...db,media,maintenance:true});
    const opened=vi.spyOn(media,"open");
    try{
      await restarted.ready();
      await expect.poll(()=>provisioningStates(call.id),{timeout:4500}).toEqual([]);
      expect((await token(a,call.id)).statusCode).toBe(200);
      expect(opened.mock.calls.filter(([id])=>id===call.id)).toHaveLength(1);
    }finally{opened.mockRestore();await restarted.close();await media.close(call.id,[])}
  },9000);

  it("F-T-016-1: keeps the records and removes the room again when a held CreateRoom is forwarded after the old settle time", async () => {
    const { a, b, call, jwt, expiresAt } = await acceptedCallWithToken(2);
    const proxy = await intermediary("unavailable");
    try {
      expect((await token(a, call.id)).statusCode).toBe(503);
      expect((await block(a, b)).statusCode).toBe(204);
      await waitPast(new Date(Date.parse(expiresAt) + 5_300));
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([1, [{ state: "ambiguous" }]]);
      await forwardHeld(proxy);
      expect(await liveKit.listRooms([call.id])).toHaveLength(1);
      await retryCleanupNow(call.id);
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([0, []]);
      const replay = await join(jwt);
      replay?.destroy();
      expect(replay).toBeNull();
    } finally {
      proxy.restore();
      await media.close(call.id, []);
    }
  }, 20_000);

  it("F-T-016-8: a redirected CreateRoom stays fenced and its single late forward is cleaned up", async () => {
    const { a, b, call, jwt } = await acceptedCallWithToken(60);
    const proxy = await intermediary("redirect");
    try {
      expect((await token(a, call.id)).statusCode).toBe(503);
      expect((await block(a, b)).statusCode).toBe(204);
      expect((await block(a, b)).statusCode).toBe(204);
      await retryCleanupNow(call.id);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([1, [{ state: "ambiguous" }]]);
      await forwardHeld(proxy);
      await retryCleanupNow(call.id);
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([0, []]);
      const replay = await join(jwt);
      replay?.destroy();
      expect(replay).toBeNull();
    } finally {
      proxy.restore();
      await media.close(call.id, []);
    }
  }, 20_000);

  it("F-T-016-1: a restart in the middle keeps the records and reconciles the late arrival", async () => {
    const { a, b, call } = await acceptedCallWithToken(2);
    const proxy = await intermediary("unavailable");
    try {
      expect((await token(a, call.id)).statusCode).toBe(503);
      expect((await block(a, b)).statusCode).toBe(204);
      // Everything a timer rule could look at is long past.
      await db.pool.query("UPDATE room_cleanup SET created_at = created_at - interval '1 day', retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
      await db.pool.query("UPDATE calls SET latest_token_exp_at = clock_timestamp() - interval '1 day' WHERE id = $1", [call.id]);
      const restarted = buildApp({ ...db, media, maintenance: true, log: (line) => logLines.push(line) });
      await restarted.ready();
      try {
        await new Promise((resolve) => setTimeout(resolve, 2_500));
        expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([1, [{ state: "ambiguous" }]]);
        await forwardHeld(proxy);
        await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
        await expect.poll(() => cleanupRows(call.id), { timeout: 4_000 }).toBe(0);
        expect(await liveKit.listRooms([call.id])).toHaveLength(0);
        expect(await provisioningStates(call.id)).toEqual([]);
      } finally {
        await restarted.close();
      }
    } finally {
      proxy.restore();
      await media.close(call.id, []);
    }
  }, 20_000);

  it("F-T-019-1541 repeated end waits for a legitimate cleanup to confirm absence", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    expect((await token(a, call.id)).statusCode).toBe(200);
    await liveKit.deleteRoom(call.id);
    let signal!: () => void;
    const entered = new Promise<void>((resolve) => { signal = resolve; });
    const upstream = globalThis.fetch;
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      const method = String(input).split("/").pop();
      if (!["RemoveParticipant", "DeleteRoom", "ListRooms"].includes(method ?? "")) return upstream(input, options);
      if (method === "RemoveParticipant") signal();
      await new Promise<void>((resolve) => setTimeout(resolve, 1850));
      options?.signal?.throwIfAborted();
      return method === "ListRooms" ? Response.json({ rooms: [] }) :
        Response.json({ code: "not_found" }, { status: 404 });
    });
    try {
      const first = Promise.resolve(action(a, call.id, "end"));
      await entered;
      const [original, repeated] = await Promise.all([first, action(b, call.id, "end")]);
      expect(await cleanupRows(call.id)).toBe(0);
      expect([original.statusCode, repeated.statusCode]).toEqual([200, 200]);
    } finally {
      fault.mockRestore();
    }
  }, 15_000);

  it("returns 204 for a block with only historical pending cleanup", async () => {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    failRoomClose.add(call.id);
    try {
      expect((await action(a, call.id, "end")).statusCode).toBe(503);
      expect((await block(a, b)).statusCode).toBe(204);
      expect(await cleanupRows(call.id)).toBe(1);
    } finally {
      failRoomClose.delete(call.id);
      await retryCleanupNow(call.id);
    }
  });

  it.each(["block", "end", "expiry"] as const)("fences a held mint-time CreateRoom through %s and confirms absence", async (operation) => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const original = await token(b, call.id);
    expect(original.statusCode).toBe(200);
    const { token: jwt, expiresAt } = original.json<{ token: string; expiresAt: string }>();
    await liveKit.deleteRoom(call.id);
    const fault = holdCreateRoom();
    // T-029 S3a: GET call is a projection and writes nothing, so the expiry is persisted by the next mutation, here the mint (the same
    // lockCall + expireCall + finishCall transaction and the same committed 503 as the old GET). The final check is still a GET.
    const terminate = (final = false) => {
      if (operation === "block") return block(a, b);
      if (operation === "end") return action(a, call.id, "end");
      return final ? send("GET", `/v1/calls/${call.id}`, a) : token(a, call.id);
    };
    try {
      expect((await token(a, call.id)).statusCode).toBe(503);
      if (operation === "expiry") {
        await db.pool.query("UPDATE calls SET accepted_at = clock_timestamp() - interval '3 days' WHERE id = $1", [call.id]);
      }
      const terminated = await terminate();
      await retryCleanupNow(call.id);
      const pending = await cleanupRows(call.id);
      const retried = operation === "expiry" ? undefined : await terminate();
      expect([await cleanupRows(call.id), await provisioningStates(call.id)]).toEqual([1, [{ state: "ambiguous" }]]);
      expect(fault.held).toHaveLength(1);
      // The intermediary forwards the original request after termination.
      const forwarded = await fault.held[0]!();
      expect(forwarded.status).toBe(200);
      await forwarded.body?.cancel();
      expect(await liveKit.listRooms([call.id])).toHaveLength(1);
      await retryCleanupNow(call.id);
      const replay = await join(jwt);
      replay?.destroy();
      expect(terminated.statusCode).toBe(operation === "block" ? 204 : 503);
      if (retried) expect(retried.statusCode).toBe(operation === "block" ? 204 : 503);
      expect(pending).toBe(1);
      expect(await cleanupRows(call.id)).toBe(0);
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
      expect(Date.parse(expiresAt)).toBeGreaterThan(Date.now());
      expect(replay).toBeNull();
      expect((await terminate(true)).statusCode).toBe(operation === "block" ? 204 : 200);
    } finally {
      fault.restore();
      await media.close(call.id, []);
    }
  });

  it("fences a held accept CreateRoom and sends it only once", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    const fault = holdCreateRoom();
    try {
      expect((await action(b, call.id, "accept")).statusCode).toBe(503);
      expect((await action(b, call.id, "accept")).statusCode).toBe(503);
      expect((await block(a, b)).statusCode).toBe(204);
      await retryCleanupNow(call.id);
      expect(await cleanupRows(call.id)).toBe(1);
      expect(fault.held).toHaveLength(1);
      const forwarded = await fault.held[0]!();
      expect(forwarded.status).toBe(200);
      await forwarded.body?.cancel();
      await retryCleanupNow(call.id);
      expect(await cleanupRows(call.id)).toBe(0);
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
      expect((await token(a, call.id)).statusCode).toBe(403);
    } finally {
      fault.restore();
      await media.close(call.id, []);
    }
  });

  it("does not create a room again when mint finds it ready", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const fault = holdCreateRoom();
    try {
      expect((await token(a, call.id)).statusCode).toBe(200);
      expect((await token(b, call.id)).statusCode).toBe(200);
      expect(fault.held).toHaveLength(0);
    } finally {
      fault.restore();
    }
  });

  it("emits one fixed-code warning when room cleanup passes the configured attempt threshold", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const before = logLines.length;
    failRoomClose.add(call.id);
    try {
      expect((await block(a, b)).statusCode).toBe(204);
      expect((await action(a, call.id, "end")).statusCode).toBe(503);
      expect(logLines.slice(before)).not.toContain('{"error":"room_cleanup_stuck"}\n');

      // Run the app's real maintenance tick to exercise the final log destination.
      const maintenance = buildApp({ ...db, media, maintenance: true, log: (line) => logLines.push(line) });
      await maintenance.ready();
      try {
        await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
        await expect.poll(() => logLines.slice(before).filter((line) => line.includes("room_cleanup_stuck")),
          { timeout: 2500 }).toEqual(['{"error":"room_cleanup_stuck"}\n']);
        await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
        await expect.poll(async () => (await db.pool.query("SELECT attempts FROM room_cleanup WHERE call_id = $1",
          [call.id])).rows[0]?.attempts, { timeout: 2500 }).toBeGreaterThan(2);
        expect(logLines.slice(before).filter((line) => line.includes("room_cleanup_stuck")))
          .toEqual(['{"error":"room_cleanup_stuck"}\n']);
      } finally {
        await maintenance.close();
      }
    } finally {
      failRoomClose.delete(call.id);
      await retryCleanupNow(call.id);
    }
  }, 10_000);

  it("releases account locks before invoking a slow VoIP provider", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    let notifyStarted!: () => void;
    const started = new Promise<void>((resolve) => { notifyStarted = resolve; });
    let finish!: () => void;
    const finishing = new Promise<void>((resolve) => { finish = resolve; });
    onVoip = async (payload) => {
      if (payload.friendshipId !== id) return;
      notifyStarted();
      await finishing;
    };
    const pending = registeredCall(a, id);
    try {
      await started;
      // NOWAIT makes a held lock fail immediately and lets us release the provider in finally.
      await db.pool.query("SELECT id FROM accounts WHERE id = ANY($1) FOR UPDATE NOWAIT", [[a.accountId, b.accountId]]);
    } finally {
      finish();
      onVoip = undefined;
      await pending;
    }
  });

  it("rings an unrelated pair before its deadline while a VoIP provider stalls", async () => {
    const [a, b, c, d] = await Promise.all([deliveryUser(), deliveryUser(), deliveryUser(), deliveryUser()]);
    const [first, second] = await Promise.all([callEnabled(a, b), callEnabled(c, d)]);
    const { socket, events } = await watch(d);
    const started = latch();
    const hold = latch();
    onVoip = async (payload) => {
      if (payload.friendshipId !== first) return;
      started.resolve();
      await hold.promise;
    };
    try {
      await registeredCall(a, first);
      await started.promise;
      const next = await registeredCall(c, second);
      await expect.poll(() => events.some((event) =>
        event.type === "call.ringing" && event.call.id === next.id), { timeout: 900 }).toBe(true);
    } finally {
      hold.resolve();
      onVoip = undefined;
      socket.close();
    }
  });

  it("preserves chat order per recipient while a locked session cannot stall unrelated chat", async () => {
    const [a, b, c, d] = await Promise.all([deliveryUser(), deliveryUser(), deliveryUser(), deliveryUser()]);
    const [first, second] = await Promise.all([friends(a, b), friends(c, d)]);
    const [left, right] = await Promise.all([watch(b), watch(d)]);
    const lock = await lockAndWait("SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", [b.accountId]);
    const messages = (events: ServerEvent[]) => events.flatMap((event) =>
      event.type === "chat.message" ? [event.message.id] : []);
    try {
      const one = ChatMessage.parse((await chat(a, first, "first")).json());
      await lock.blocked();
      const two = ChatMessage.parse((await chat(a, first, "second")).json());
      const three = ChatMessage.parse((await chat(c, second, "unrelated")).json());
      await expect.poll(() => messages(right.events), { timeout: 900 }).toEqual([three.id]);
      expect(messages(left.events)).toEqual([]);
      await lock.release();
      await expect.poll(() => messages(left.events)).toEqual([one.id, two.id]);
    } finally {
      await lock.release();
      left.socket.close();
      right.socket.close();
    }
  });

  it("F-T-016-9: one locked session with many sockets cannot exhaust the DB pool for unrelated chat", async () => {
    const [a, b, c, d] = await Promise.all([deliveryUser(), deliveryUser(), deliveryUser(), deliveryUser()]);
    const [first, second] = await Promise.all([friends(a, b), friends(c, d)]);
    const lockedSockets = await Promise.all(Array.from({ length: 10 }, () => watch(b)));
    const right = await watch(d);
    const lock = await lockAndWait("SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", [b.accountId]);
    try {
      expect((await chat(a, first, "to the locked session")).statusCode).toBe(201);
      await lock.blocked();
      const started = Date.now();
      const response = await chat(c, second, "unrelated");
      expect(response.statusCode).toBe(201);
      expect(Date.now() - started).toBeLessThan(1_500);
      const unrelated = ChatMessage.parse(response.json());
      await expect.poll(() => right.events.flatMap((event) =>
        event.type === "chat.message" ? [event.message.id] : []), { timeout: 900 }).toEqual([unrelated.id]);
    } finally {
      await lock.release();
      for (const { socket } of lockedSockets) socket.close();
      right.socket.close();
    }
  }, 20_000);

  it.each(["chat.message", "consent.mutual"] as const)(
    "blocks promptly and drops stale %s pushes while the provider stalls", async (kind) => {
      const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
      const id = await callEnabled(a, b);
      const call = await registeredCall(a, id);
      expect((await action(b, call.id, "accept")).statusCode).toBe(200);
      await expect.poll(() => standard).toContainEqual({
        account: b.accountId, payload: { kind: "chat.message", friendshipId: id },
      });
      const sendPush = kind === "chat.message" ? () => chat(a, id) : async () => {
        await toggle(a, id, false);
        return toggle(a, id, true);
      };
      let started = false;
      const hold = latch();
      const sent: StandardPushPayload[] = [];
      const delivered = latch();
      onStandard = async (account, payload, signal, canSend) => {
        if (account !== b.accountId || payload.kind !== kind || payload.friendshipId !== id) return;
        started = true;
        await hold.promise;
        if (!signal?.aborted && (!canSend || await canSend())) sent.push(payload);
        delivered.resolve();
      };
      let blocked: ReturnType<typeof block> | undefined;
      let queued: ReturnType<typeof chat> | undefined;
      try {
        await sendPush();
        await expect.poll(() => started, { timeout: 700 }).toBe(true);
        if (kind === "chat.message") queued = chat(a, id, "queued");
        blocked = block(a, b);
        await expect.poll(async () => (await db.pool.query("SELECT state FROM calls WHERE id = $1", [call.id]))
          .rows[0]?.state, { timeout: 700 }).toBe("ended");
        expect((await blocked).statusCode).toBe(204);
        hold.resolve();
        await delivered.promise;
        expect(sent).toEqual([]);
      } finally {
        hold.resolve();
        onStandard = undefined;
        await blocked;
        await queued;
      }
    });

  it("warns with a fixed code and aborts a hung push provider", async () => {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    const id = await friends(a, b);
    const hold = latch();
    let signal: AbortSignal | undefined;
    const before = logLines.length;
    onStandard = async (_account, payload, receivedSignal) => {
      if (payload.kind !== "chat.message" || payload.friendshipId !== id) return;
      signal = receivedSignal;
      await hold.promise;
    };
    try {
      await chat(a, id);
      await expect.poll(() => logLines.slice(before).filter((line) => line.includes("delivery_dropped")),
        { timeout: 2_000 }).toEqual(['{"error":"delivery_dropped"}\n']);
      expect(signal?.aborted).toBe(true);
    } finally {
      hold.resolve();
      onStandard = undefined;
    }
  });

  it("warns on delivery overflow and keeps one active dispatch per recipient", async () => {
    const hold = latch();
    let invoked = 0;
    const dropped = vi.fn();
    const delivery = new Delivery({
      standard() { invoked++; return hold.promise; },
      voip() {},
    }, dropped);
    try {
      for (let i = 0; i < 257; i++) void delivery.standard("recipient", { kind: "friend.request.received" });
      await expect.poll(() => [dropped.mock.calls.length, invoked], { timeout: 600 }).toEqual([1, 1]);
    } finally {
      hold.resolve();
    }
  });

  it("limits concurrent pushes for distinct recipients to four workers", async () => {
    const hold = latch();
    const started: string[] = [];
    const delivery = new Delivery({
      async standard(account) { started.push(account); await hold.promise; },
      voip() {},
    });
    const recipients = Array.from({ length: 8 }, (_, index) => `recipient-${index}`);
    try {
      for (const account of recipients) void delivery.standard(account, { kind: "friend.request.received" });
      await expect.poll(() => started, { timeout: 600 }).toEqual(recipients.slice(0, 4));
      hold.resolve();
      await expect.poll(() => started).toEqual(recipients);
    } finally {
      hold.resolve();
    }
  });

  it("clamps the JWT expiry to the accepted-call deadline (regression guard)", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const { rows } = await db.pool.query<{ deadline: Date }>(`
      UPDATE calls SET accepted_at = date_trunc('second', clock_timestamp()) - $2 * interval '1 minute' + interval '10 seconds'
      WHERE id = $1 RETURNING accepted_at + $2 * interval '1 minute' AS deadline
    `, [call.id, db.config.CALL_MAX_DURATION_MINUTES]);
    const response = await token(a, call.id);
    expect(response.statusCode).toBe(200);
    const { token: jwt, expiresAt } = response.json<{ token: string; expiresAt: string }>();
    const { exp, nbf } = JSON.parse(Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8")) as
      { exp: number; nbf: number };
    expect(exp * 1000).toBeLessThanOrEqual(rows[0]!.deadline.getTime());
    expect(exp - nbf).toBeGreaterThan(0);
    expect(exp - nbf).toBeLessThanOrEqual(10);
    expect(Date.parse(expiresAt)).toBe(exp * 1000);
  });

  it("suppresses ring and VoIP delivery if the ring deadline passes before commit", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    const watcher = await watch(b);
    // The deferred trigger holds this transaction past its ring deadline after the handler has built the call.
    await db.pool.query(`
      CREATE FUNCTION delay_test_ring() RETURNS trigger LANGUAGE plpgsql AS
      $$ BEGIN PERFORM pg_sleep(2.05); RETURN NEW; END; $$;
      CREATE CONSTRAINT TRIGGER delay_test_ring AFTER INSERT ON calls
      DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION delay_test_ring();
    `);
    try {
      const call = await registeredCall(a, id);
      expect(call.state).toBe("expired");
      expect((await send("GET", `/v1/calls/${call.id}`, a)).json()).toMatchObject({ state: "expired" });
      await expect.poll(() => watcher.events.some((event) => event.type === "call.expired" && event.callId === call.id)).toBe(true);
      expect(watcher.events.filter((event) => event.type === "call.ringing")).toEqual([]);
      expect(voip.find((event) => event.payload.callId === call.id)).toBeUndefined();
    } finally {
      await db.pool.query("DROP TRIGGER delay_test_ring ON calls; DROP FUNCTION delay_test_ring()");
      watcher.socket.close();
    }
  });

  it("suppresses ringing when the recipient session lock outlasts the deadline", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await callEnabled(a, b);
    const watcher = await watch(b);
    const lock = await lockAndWait("SELECT 1 FROM sessions WHERE account_id = $1 FOR UPDATE", [b.accountId]);
    const pending = registeredCall(a, id);
    try {
      await lock.blocked();
      const { rows } = await db.pool.query<{ ring_expires_at: Date }>(
        "SELECT ring_expires_at FROM calls WHERE friendship_id = $1", [id]);
      await waitPast(rows[0]!.ring_expires_at);
      await lock.release();
      const call = await pending;
      expect(call.state).toBe("ringing");
      expect((await send("GET", `/v1/calls/${call.id}`, a)).json()).toMatchObject({ state: "expired" });
      // T-029 S3a: the GET above is a projection and writes nothing; the next mutation (a hang-up of the stale ring) persists the expiry
      // and emits call.expired, as the old GET did.
      expect((await action(a, call.id, "cancel")).json()).toEqual({ error: "ring_expired" });
      await expect.poll(() => watcher.events.some((event) => event.type === "call.expired")).toBe(true);
      expect(watcher.events.map((event) => event.type)).not.toContain("call.ringing");
      expect(voip.some((event) => event.payload.callId === call.id)).toBe(false);
    } finally {
      await lock.release();
      await pending;
      watcher.socket.close();
    }
  });

  it("ends the call when a participant-mapping lock wait crosses the mint deadline", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const { rows } = await db.pool.query<{ deadline: Date }>(`
      UPDATE calls SET accepted_at = clock_timestamp() - $2 * interval '1 minute' + interval '1 second'
      WHERE id = $1 RETURNING accepted_at + $2 * interval '1 minute' AS deadline
    `, [call.id, db.config.CALL_MAX_DURATION_MINUTES]);
    const lock = await lockAndWait("LOCK TABLE call_participants IN ACCESS EXCLUSIVE MODE");
    failRoomClose.add(call.id);
    const pending = token(a, call.id);
    try {
      await lock.blocked();
      await waitPast(rows[0]!.deadline);
      await lock.release();
      const response = await pending;
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ error: "not_accepted" });
      expect((await send("GET", `/v1/calls/${call.id}`, a)).json()).toMatchObject({ state: "ended" });
      expect((await db.pool.query("SELECT attempts FROM room_cleanup WHERE call_id = $1", [call.id])).rows)
        .toEqual([{ attempts: 1 }]);
    } finally {
      failRoomClose.delete(call.id);
      await lock.release();
      await pending;
    }
    await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
    await retryRoomCleanup({ ...db, media, warnRoomCleanup: () => undefined });
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
  });

  it("recreates an evicted LiveKit room before issuing a usable token", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    await liveKit.deleteRoom(call.id);
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    const response = await token(a, call.id);
    expect(response.statusCode).toBe(200);
    expect(await liveKit.listRooms([call.id])).toHaveLength(1);
    const socket = await join(response.json<{ token: string }>().token);
    try {
      expect(socket).not.toBeNull();
      await expect.poll(async () => (await liveKit.listParticipants(call.id)).length).toBe(1);
    } finally {
      socket?.destroy();
    }
  });

  it("LiveKit refuses a valid room-scoped JWT when the room does not exist", async () => {
    const room = newOpaqueId("call");
    const credential = new AccessToken(db.config.LIVEKIT_API_KEY, db.config.LIVEKIT_API_SECRET, {
      identity: newOpaqueId("cp"), ttl: 60,
    });
    credential.addGrant({ room, roomJoin: true });
    const jwt = await credential.toJwt();
    try {
      expect(await liveKit.listRooms([room])).toHaveLength(0);
      const unexpected = await join(jwt);
      unexpected?.destroy();
      expect(unexpected).toBeNull();
      expect(await liveKit.listRooms([room])).toHaveLength(0);
      await liveKit.createRoom({ name: room });
      const control = await join(jwt);
      control?.destroy();
      expect(control).not.toBeNull();
    } finally {
      if ((await liveKit.listRooms([room])).length) await liveKit.deleteRoom(room);
    }
  });

  it("declines the blocked sender’s pending request and hides the block", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const watcher = await watch(a);
    const incoming = await requestFriend(a, b);
    expect((await block(b, a)).statusCode).toBe(204);
    expect((await requestAction(incoming, b, "accept")).statusCode).toBe(409);
    expect((await send("GET", "/v1/friend-requests", a)).json<{ items: FriendRequest[] }>().items).toContainEqual(expect.objectContaining({
      id: incoming.id, status: "declined",
    }));
    await expect.poll(() => watcher.events.some((event) =>
      event.type === "friend.request.updated" && event.request.status === "declined")).toBe(true);
    expect(watcher.events.some((event) => event.type === "block.applied")).toBe(false);
    watcher.socket.close();
  });

  it("returns the same 404 for removed, suspended and unknown friendships", async () => {
    const [a, b, c] = await Promise.all([user(), user(), user()]);
    const removed = await callEnabled(a, b);
    const suspended = await callEnabled(a, c);
    expect((await block(b, a)).statusCode).toBe(204);
    await db.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [c.accountId]);
    for (const id of [removed, suspended, newOpaqueId("fshp")]) {
      const response = await ring(a, id);
      expect(response.statusCode).toBe(404);
      expect(response.json()).toEqual({ error: "not_found" });
    }
  });

  it("returns the same token 404 for real and fake calls without locking their account rows", async () => {
    const [a, b, outsider] = await Promise.all([user(), user(), user()]);
    const call = await registeredCall(a, await callEnabled(a, b));
    const locked = await db.pool.connect();
    await locked.query("BEGIN");
    try {
      await locked.query("SELECT id FROM accounts WHERE id = $1 FOR UPDATE", [a.accountId]);
      const denied = await Promise.race([
        Promise.all([token(outsider, call.id), token(outsider, newOpaqueId("call"))]),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
      ]);
      expect(denied?.map((response) => [response.statusCode, response.json()])).toEqual([
        [404, { error: "not_found" }], [404, { error: "not_found" }],
      ]);
    } finally {
      await locked.query("ROLLBACK");
      locked.release();
    }
  });

  it("rechecks warm-up, consent, suspension and declared adulthood from storage at mint time", async () => {
    const [a, b] = await Promise.all([user(), user()]);
    const id = await friends(a, b);
    const forcedId = newOpaqueId("call");
    await db.pool.query(`
      INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at, state)
      VALUES ($1,$2,$3,$4,clock_timestamp(),clock_timestamp() + interval '2 seconds','accepted')
    `, [forcedId, id, a.accountId, b.accountId]);
    async function refused(reason: string) {
      await expectRefusedToken(a, forcedId, reason);
      expect((await db.pool.query("SELECT 1 FROM call_participants WHERE call_id = $1", [forcedId])).rowCount).toBe(0);
    }

    await db.pool.query("INSERT INTO consents VALUES ($1,$2),($1,$3)", [id, a.accountId, b.accountId]);
    await refused("not_warmed_up");
    await db.pool.query("UPDATE friendships SET warmed_up_at = clock_timestamp() WHERE id = $1", [id]);
    await db.pool.query("DELETE FROM consents WHERE friendship_id = $1", [id]);
    await refused("no_mutual_consent");
    await toggle(a, id, true);
    await toggle(b, id, true);
    await db.pool.query("UPDATE accounts SET declared_adult = false WHERE id = $1", [b.accountId]);
    await refused("not_adult");
    await db.pool.query("UPDATE accounts SET declared_adult = true, status = 'suspended' WHERE id = $1", [b.accountId]);
    await refused("suspended");
    expect((await token(b, forcedId)).statusCode).toBe(403);
    await db.pool.query("UPDATE accounts SET status = 'active' WHERE id = $1", [b.accountId]);
    const forcedRoom = await liveKit.createRoom({ name: forcedId });
    roomsOpened.add(forcedId);
    // T-019.1e: a call without a retained generation reads as stale, so the forced call carries the live room's.
    await db.pool.query(`UPDATE calls SET room_ready_at = clock_timestamp(), room_provisioned_once = true,
      room_nonce = $2, room_sid = $3 WHERE id = $1`, [forcedId, forcedRoom.metadata, forcedRoom.sid]);
    expect((await token(a, forcedId)).statusCode).toBe(200);
    await db.pool.query("INSERT INTO blocks VALUES ($1,$2)", [b.accountId, a.accountId]);
    await expectRefusedToken(a, forcedId, "blocked");
  });

  it("validates reports and retains preserved rows both before and after their retention date", async () => {
    const [a, b, c] = await Promise.all([user(), user(), user()]);
    const id = await callEnabled(a, b);
    const call = await registeredCall(a, id);
    const message = ChatMessage.parse((await chat(b, id)).json());
    const report = (account: User, data: object) => send("POST", "/v1/reports", account, {
      targetAccountId: b.accountId, category: "other", ...data,
    });
    const reportText = "he threatened to find me in Karachi";
    expect((await report(a, { context: "profile", text: "x".repeat(1001) })).statusCode).toBe(400);
    expect((await report(a, { context: "profile", callId: call.id })).statusCode).toBe(400);
    expect((await report(c, { context: "call", callId: call.id })).statusCode).toBe(404);
    expect((await report(c, { context: "chat", messageId: message.id })).statusCode).toBe(404);
    expect((await report(a, { context: "profile", text: reportText })).statusCode).toBe(204);
    expect((await db.pool.query("SELECT text FROM reports WHERE reporter = $1", [a.accountId])).rows[0].text).toBe(reportText);
    expect((await report(a, { context: "chat", messageId: message.id })).statusCode).toBe(204);
    expect((await report(a, { context: "call", callId: call.id })).statusCode).toBe(204);
    const { rows } = await db.pool.query<{ id: string; context: string; created_at: Date; retain_until: Date }>(
      "SELECT id, context, created_at, retain_until FROM reports WHERE reporter = $1", [a.accountId]);
    expect(rows.every((row) => row.retain_until.getTime() - row.created_at.getTime() === 30 * DAY_MS)).toBe(true);
    const profile = rows.find((row) => row.context === "profile")!.id;
    const chatReport = rows.find((row) => row.context === "chat")!.id;
    const callReport = rows.find((row) => row.context === "call")!.id;
    await db.pool.query("UPDATE reports SET retain_until = clock_timestamp() - interval '1 day' WHERE id = $1", [profile]);
    expect(await preserveReport(db.pool, chatReport)).toBe(true);
    await expect(db.pool.query("DELETE FROM reports WHERE id = $1", [chatReport])).rejects.toThrow("preserved reports");
    await expect(db.pool.query("UPDATE reports SET retain_until = retain_until - interval '1 day' WHERE id = $1", [chatReport]))
      .rejects.toThrow();
    await db.pool.query(`UPDATE reports SET preserved = true, preserved_at = clock_timestamp() - interval '400 days',
      retain_until = clock_timestamp() - interval '1 day' WHERE id = $1`, [callReport]);
    const oldButRetained = newOpaqueId("rpt");
    await db.pool.query(`INSERT INTO reports (id, reporter, target, context, category, created_at, preserved, preserved_at, retain_until)
      VALUES ($1,$2,$3,'profile','other',clock_timestamp() - interval '402 days',true,
        clock_timestamp() - interval '401 days',clock_timestamp() + interval '30 days')`, [oldButRetained, a.accountId, b.accountId]);
    expect(await deleteExpiredReports(db.pool)).toBe(1);
    const remaining = await db.pool.query<{ id: string }>("SELECT id FROM reports WHERE reporter = $1", [a.accountId]);
    expect(remaining.rows.map((row) => row.id).sort()).toEqual([chatReport, callReport, oldButRetained].sort());
  });

  it("rate-limits repeated registration attempts through Redis", async () => {
    const body = requestBody("grove_tulip");
    // Since T-048 S3a a repeat replaces the unused account, as after a lost reply; the limit per phone still counts it.
    for (let attempt = 0; attempt < 5; attempt++) expect((await send("POST", "/v1/accounts", undefined, body)).statusCode).toBe(201);
    expect((await send("POST", "/v1/accounts", undefined, body)).json()).toEqual({ error: "rate_limited" });
  });

  // T-019.1b (join-check design 3): the settle step stores the room generation and a cleanup row fences provisioning.
  type Generation = { room_nonce: string | null; room_sid: string | null };
  const generation = async (callId: string) => (await db.pool.query<Generation>(
    "SELECT room_nonce, room_sid FROM calls WHERE id = $1", [callId])).rows[0]!;
  const liveGeneration = async (callId: string): Promise<Generation> => {
    const rooms = await liveKit.listRooms([callId]);
    expect(rooms).toHaveLength(1);
    return { room_nonce: rooms[0]!.metadata, room_sid: rooms[0]!.sid };
  };
  const ringingCall = async () => {
    const [a, b] = await Promise.all([deliveryUser(), deliveryUser()]);
    return { a, b, call: await registeredCall(a, await callEnabled(a, b)) };
  };
  const provisioningRows = async (callId: string) =>
    (await db.pool.query("SELECT 1 FROM room_provisioning WHERE call_id = $1", [callId])).rowCount;

  it("T-019.1b: accepting a call stores the created room's nonce and SID as the generation", async () => {
    const { b, call } = await ringingCall();
    expect(await generation(call.id)).toEqual({ room_nonce: null, room_sid: null });
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const live = await liveGeneration(call.id);
    expect(live.room_sid).toBeTruthy();
    expect(await generation(call.id)).toEqual(live);
  });

  it("T-019.1b: a token-route repair settles a new generation that replaces the old one", async () => {
    const { a, call } = await acceptedCallWithToken(60);
    const before = await generation(call.id);
    expect(before.room_sid).toBeTruthy();
    expect((await token(a, call.id)).statusCode).toBe(200);
    const live = await liveGeneration(call.id);
    expect(live).not.toEqual(before);
    expect((await generation(call.id)).room_nonce).toBe(live.room_nonce);
  });

  it("T-019.1b: a create that arrives late is settled from the probe with the probed SID", async () => {
    const { b, call } = await ringingCall();
    const fault = holdCreateRoom();
    try {
      expect((await action(b, call.id, "accept")).statusCode).toBe(503);
    } finally {
      fault.restore();
    }
    expect(await generation(call.id)).toEqual({ room_nonce: null, room_sid: null });
    const forwarded = await fault.held[0]!();
    expect(forwarded.status).toBe(200);
    await forwarded.body?.cancel();
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    expect(await generation(call.id)).toEqual(await liveGeneration(call.id));
  });

  it("T-019.1b: settle stores the nonce with an optional SID and only for the live attempt that created the room", async () => {
    const { b, call } = await ringingCall();
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const services = { ...db, delivery: new Delivery(undefined), rate: {} as never, media, warnRoomCleanup: () => undefined };
    const settle = async (nonce: string, created: boolean, sid?: string, recorded = nonce) => {
      await db.pool.query("UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL WHERE id = $1", [call.id]);
      await db.pool.query("DELETE FROM room_provisioning WHERE call_id = $1", [call.id]);
      await db.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'repair', 'sending')",
        [call.id, recorded]);
      await change(db.pool, async (client, deliver) => {
        const { call: current } = await lockCall(client, call.id);
        await settleRoomProvisioning(client, deliver, services, current, { nonce, kind: "repair", state: "sending" },
          created, sid);
      });
      const { rows } = await db.pool.query<Generation & { ready: boolean }>(
        "SELECT room_nonce, room_sid, room_ready_at IS NOT NULL AS ready FROM calls WHERE id = $1", [call.id]);
      return rows[0]!;
    };
    expect(await settle("room_t1b_a", true, "RM_t1b_a")).toEqual({ room_nonce: "room_t1b_a", room_sid: "RM_t1b_a", ready: true });
    expect(await settle("room_t1b_b", true)).toEqual({ room_nonce: "room_t1b_b", room_sid: null, ready: true });
    expect(await settle("room_t1b_c", false, "RM_t1b_c")).toEqual({ room_nonce: null, room_sid: null, ready: false });
    // The attempt's record was already settled or released elsewhere: nothing is stored.
    expect(await settle("room_t1b_d", true, "RM_t1b_d", "room_t1b_other"))
      .toEqual({ room_nonce: null, room_sid: null, ready: false });
  });

  // F-T-019-801: a stuck cleanup is backed off (retry_at in the future); the fence must hold for it as well as for a due row.
  const CLEANUP_ROWS = [["due", "clock_timestamp()"], ["backed-off", "clock_timestamp() + interval '1 hour'"]] as const;

  it.each(CLEANUP_ROWS)("T-019.1b: a %s room_cleanup row fences accept, and the call is accepted once it is gone", async (_kind, retryAt) => {
    const { b, call } = await ringingCall();
    await db.pool.query(`INSERT INTO room_cleanup (call_id, retry_at) VALUES ($1, ${retryAt})`, [call.id]);
    expect((await action(b, call.id, "accept")).statusCode).toBe(503);
    expect((await db.pool.query("SELECT state FROM calls WHERE id = $1", [call.id])).rows).toEqual([{ state: "ringing" }]);
    expect(await provisioningRows(call.id)).toBe(0);
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    await db.pool.query("DELETE FROM room_cleanup WHERE call_id = $1", [call.id]);
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    expect(await liveGeneration(call.id)).toEqual(await generation(call.id));
  });

  it.each(CLEANUP_ROWS)("T-019.1b: a %s room_cleanup row fences prepareRoom: an accepted call without a room reserves nothing until it is gone", async (_kind, retryAt) => {
    const { b, call } = await ringingCall();
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    await liveKit.deleteRoom(call.id);
    await db.pool.query(`UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL,
      room_retry_at = clock_timestamp() WHERE id = $1`, [call.id]);
    await db.pool.query(`INSERT INTO room_cleanup (call_id, retry_at) VALUES ($1, ${retryAt})`, [call.id]);
    const opened = vi.spyOn(media, "open");
    try {
      expect((await action(b, call.id, "accept")).statusCode).toBe(503);
      // F-T-019-802: the fenced call backs off, so reconcileAcceptedCalls does not pick it first on every tick.
      expect((await db.pool.query<{ backed_off: boolean }>(
        "SELECT room_retry_at > clock_timestamp() AS backed_off FROM calls WHERE id = $1", [call.id])).rows)
        .toEqual([{ backed_off: true }]);
      expect(await provisioningRows(call.id)).toBe(0);
      expect(opened.mock.calls.filter(([id]) => id === call.id)).toHaveLength(0);
      expect(await liveKit.listRooms([call.id])).toHaveLength(0);
      await db.pool.query("DELETE FROM room_cleanup WHERE call_id = $1", [call.id]);
      expect((await action(b, call.id, "accept")).statusCode).toBe(200);
      expect(opened.mock.calls.filter(([id]) => id === call.id)).toHaveLength(1);
    } finally {
      opened.mockRestore();
    }
    expect(await generation(call.id)).toEqual(await liveGeneration(call.id));
  });

  // T-019.1e (design 3): the token route compares SID and metadata, fences on a cleanup row and settles with the SID.
  const acceptedRoom = async () => {
    const { b, call } = await ringingCall();
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    return { b, call, retained: await liveGeneration(call.id) };
  };

  // D-160 (accepted residual, F-T-019-1921/1942): a name-addressed DeleteRoom that was delayed or uncertain can still be
  // applied after absence was confirmed and a fresh generation was minted. LiveKit cannot bind it to a SID, so the late
  // delete may remove the fresh room (availability only); the next token request for the live call rebuilds it.
  it("D-160: a delayed stale-room deletion may remove the fresh generation, and the next token request rebuilds the room", async () => {
    const { b, call } = await acceptedRoom();
    await liveKit.deleteRoom(call.id);
    await media.open(call.id, "room_late_forward");
    const proxy = await hop("unavailable");
    const direct = media.close;
    // Forward only the delete to the intermediary. The mapped identities are absent.
    media.close = (id) => liveKitMedia({ ...db.config, LIVEKIT_URL: proxy.url }).close(id, []);
    try {
      expect((await token(b, call.id)).statusCode).toBe(503);
      expect(await cleanupRows(call.id)).toBe(1);
      media.close = direct;
      await db.pool.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);
      await retryRoomCleanup({ ...db, media, warnRoomCleanup: () => undefined });
      expect((await token(b, call.id)).statusCode).toBe(200);
      const fresh = await liveGeneration(call.id);
      expect(await generation(call.id)).toEqual(fresh);
      await forwardHeld(proxy);
      // The residual: the late delete removed the fresh room.
      expect(await liveKit.listRooms([call.id])).toEqual([]);
      // The call is still live and eligible: the next token request rebuilds the room in a new generation.
      expect((await token(b, call.id)).statusCode).toBe(200);
      const rebuilt = await liveGeneration(call.id);
      expect(rebuilt.room_sid).not.toBe(fresh.room_sid);
      expect(await generation(call.id)).toEqual(rebuilt);
      expect(await cleanupRows(call.id)).toBe(0);
    } finally {
      media.close = direct;
      proxy.close();
    }
  });

  it("T-019.1e: a stale room on a live call is closed bound to its SID, then the next token request mints in a new generation", async () => {
    const { b, call, retained } = await acceptedRoom();
    await liveKit.deleteRoom(call.id);
    const staleSid = await media.open(call.id, "room_late_forward");
    expect((await token(b, call.id)).statusCode).toBe(503);
    expect(await liveKit.listRooms([call.id])).toHaveLength(0);
    expect(await generation(call.id)).toEqual({ room_nonce: null, room_sid: null });
    expect((await db.pool.query("SELECT 1 FROM room_cleanup WHERE call_id = $1", [call.id])).rowCount).toBe(0);
    expect((await token(b, call.id)).statusCode).toBe(200);
    const fresh = await liveGeneration(call.id);
    expect(fresh).toEqual(await generation(call.id));
    expect([fresh.room_sid, fresh.room_nonce]).not.toContain(staleSid);
    expect(fresh).not.toEqual(retained);
  });

  it("F-T-019-1922 changing SID during participant removal requires a new decision before deletion", async () => {
    const { b, call } = await acceptedRoom();
    await liveKit.deleteRoom(call.id);
    const stale = await media.open(call.id, "room_late_forward");
    const upstream = globalThis.fetch;
    let replacement: string | undefined;
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, options) => {
      const result = await upstream(input, options);
      if (String(input).endsWith("/RemoveParticipant") && !replacement) {
        await liveKit.deleteRoom(call.id);
        replacement = await media.open(call.id, "room_second_forward");
      }
      return result;
    });
    try {
      expect((await token(b, call.id)).statusCode).toBe(503);
      expect(replacement).toBeDefined();
      expect(replacement).not.toBe(stale);
      expect((await liveKit.listRooms([call.id])).map(r => r.sid)).toEqual([replacement]);
    } finally {
      fault.mockRestore();
    }
  });

  it("T-019.1e: a room_cleanup row fences the token route's repair create until it is gone", async () => {
    const { b, call } = await acceptedRoom();
    await liveKit.deleteRoom(call.id);
    await db.pool.query("INSERT INTO room_cleanup (call_id, retry_at) VALUES ($1, clock_timestamp() + interval '1 hour')", [call.id]);
    const opened = vi.spyOn(media, "open");
    try {
      expect((await token(b, call.id)).statusCode).toBe(503);
      expect(await provisioningRows(call.id)).toBe(0);
      expect(opened.mock.calls.filter(([id]) => id === call.id)).toHaveLength(0);
      await db.pool.query("DELETE FROM room_cleanup WHERE call_id = $1", [call.id]);
      expect((await token(b, call.id)).statusCode).toBe(200);
      expect(opened.mock.calls.filter(([id]) => id === call.id)).toHaveLength(1);
    } finally {
      opened.mockRestore();
    }
  });

  it("T-019.1e: the token route settles a create it finds by nonce with the probed SID, so the call is not stale", async () => {
    const { b, call, retained } = await acceptedRoom();
    await db.pool.query("UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL WHERE id = $1", [call.id]);
    await db.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, $2, 'repair', 'sending')",
      [call.id, retained.room_nonce]);
    expect((await token(b, call.id)).statusCode).toBe(200);
    expect(await generation(call.id)).toEqual(retained);
    expect((await token(b, call.id)).statusCode).toBe(200);
  });

  // F-T-019-901 (inherited F-T-016-15): a CreateRoom that fails with a falsy value is still a failed create.
  it("F-T-019-901: a CreateRoom fetch rejecting with undefined is not a success: no room, no generation, record kept", async () => {
    const { b, call } = await ringingCall();
    const upstream = globalThis.fetch;
    const fault = vi.spyOn(globalThis, "fetch").mockImplementation((input, init) =>
      String(input).endsWith("/CreateRoom") ? Promise.reject(undefined) : upstream(input, init));
    try {
      const response = await action(b, call.id, "accept");
      const { rows } = await db.pool.query<Generation & { ready: boolean }>(
        "SELECT room_nonce, room_sid, room_ready_at IS NOT NULL AS ready FROM calls WHERE id = $1", [call.id]);
      expect({ status: response.statusCode, ...rows[0]!, rooms: (await liveKit.listRooms([call.id])).length,
        pending: (await db.pool.query("SELECT state FROM room_provisioning WHERE call_id = $1", [call.id])).rows })
        .toEqual({ status: 503, room_nonce: null, room_sid: null, ready: false, rooms: 0, pending: [{ state: "ambiguous" }] });
    } finally {
      fault.mockRestore();
    }
  });

  // F-T-019-903: only a call that is still accepted is settled, on both guards (state, and the deadline in expireCall).
  it("F-T-019-903: an ended call, and a call that passed its deadline, is never settled with a generation", async () => {
    const { b, call } = await ringingCall();
    expect((await action(b, call.id, "accept")).statusCode).toBe(200);
    const services = { ...db, delivery: new Delivery(undefined), rate: {} as never, media, warnRoomCleanup: () => undefined };
    const settle = async (setup: string) => {
      await db.pool.query(`UPDATE calls SET room_ready_at = NULL, room_nonce = NULL, room_sid = NULL, ${setup} WHERE id = $1`, [call.id]);
      await db.pool.query("DELETE FROM room_provisioning WHERE call_id = $1", [call.id]);
      await db.pool.query("INSERT INTO room_provisioning (call_id, nonce, kind, state) VALUES ($1, 'room_t1b_end', 'accept', 'sending')",
        [call.id]);
      await change(db.pool, async (client, deliver) => {
        const { call: current } = await lockCall(client, call.id);
        await settleRoomProvisioning(client, deliver, services, current,
          { nonce: "room_t1b_end", kind: "accept", state: "sending" }, true, "RM_t1b_end");
      });
      return (await db.pool.query<Generation & { ready: boolean; state: string }>(
        "SELECT state, room_nonce, room_sid, room_ready_at IS NOT NULL AS ready FROM calls WHERE id = $1", [call.id])).rows[0]!;
    };
    expect(await settle("accepted_at = clock_timestamp() - interval '3 days'"))
      .toEqual({ state: "ended", room_nonce: null, room_sid: null, ready: false });
    expect(await settle("state = 'ended'")).toEqual({ state: "ended", room_nonce: null, room_sid: null, ready: false });
  });

  it("charges the shared registration budget only for schema-valid and moderated handles", async () => {
    const limited = buildApp({ ...db, redisPrefix: `${db.redisPrefix}:registration-cap` });
    try {
      const register = (handle: string, declaredAdult: boolean) => limited.inject({
        method: "POST", url: "/v1/accounts", payload: { ...requestBody(handle), declaredAdult },
      });
      for (let attempt = 0; attempt < 120; attempt++) {
        const junk = attempt % 2 === 0 ? register("grove_leaf", false) : register("Jane_Smith", true);
        expect((await junk).statusCode).toBe(400);
      }
      expect((await register("grove_leaf", true)).statusCode).toBe(201);
      for (let attempt = 1; attempt < 120; attempt++) {
        // Same handle, fresh install ID: valid attempts count even if the handle already exists.
        expect((await register("grove_leaf", true)).statusCode).toBe(409);
      }
      const denied = await register("grove_moth", true);
      expect(denied.statusCode).toBe(429);
      expect(denied.json()).toEqual({ error: "rate_limited" });
    } finally {
      await limited.close();
    }
  });
});
