// T-034 S1, acceptance test 3: the account creation date is stored but never leaves the server in a profile or discovery
// response (PROJECT.md privacy rule).
// T-041 S4a (D-252): the email confirmation time too, and neither may show in any later reply, event, push or log line.
import { randomUUID } from "node:crypto";

import { DiscoveryPage, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { EVENT_PROTOCOL } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

// A date no random id or token can spell, so finding it in a body means the column leaked under any key.
const MARKER = "1999-01-02";
const EMAIL_MARKER = "1998-03-04";

describe.skipIf(skipDbTests)("account creation date and email confirmation time stay on the server", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let origin: string;
  const sockets: WebSocket[] = [];
  // Every reply, event, push and log line of the journey.
  const [events, pushes, logs, replies]: [string[], string[], string[], string[]] = [[], [], [], []];

  beforeAll(async () => {
    db = await isolatedDatabase();
    const push = (_account: string, payload: object) => { pushes.push(JSON.stringify(payload)); };
    app = buildApp({ ...db, media: roomStub().media, log: (line) => logs.push(line), push: { standard: push, voip: push } });
    origin = `ws://127.0.0.1:${await startServer(app, 0)}`;
  }, 40_000);

  afterAll(async () => {
    for (const socket of sockets) socket.close();
    await app?.close();
    await db?.close();
  });

  async function register(handle: string) {
    const response = await app.inject({ method: "POST", url: "/v1/accounts", payload: {
      installId: randomUUID(), handle, clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true,
    } });
    expect(response.statusCode).toBe(201);
    replies.push(response.body);
    return RegisterResponse.parse(response.json());
  }

  type User = Awaited<ReturnType<typeof register>>;

  async function send(user: User, method: "GET" | "POST" | "PUT", url: string, payload?: object) {
    const response = await app.inject({ method, url, ...(payload ? { payload } : {}),
      headers: { authorization: `Bearer ${user.sessionToken}` } });
    expect(response.statusCode, `${method} ${url}: ${response.body}`).toBeLessThan(300);
    replies.push(response.body);
    return response.body ? response.json() : undefined;
  }

  async function watch(user: User) {
    const socket = new WebSocket(`${origin}/v1/events`, [EVENT_PROTOCOL, user.sessionToken]);
    sockets.push(socket);
    socket.addEventListener("message", (event) => events.push(String(event.data)));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
  }

  const eventTypes = () => events.map((event) => JSON.parse(event).type);
  const pushKinds = () => pushes.map((push) => JSON.parse(push).kind);

  // Friend request, chat, settings, consent, a call with its room token, a report and a block, through every reply.
  async function journey(me: User, other: User) {
    const request = await send(me, "POST", "/v1/friend-requests", { to: other.accountId, introPromptId: "new_here" });
    await send(other, "GET", "/v1/friend-requests");
    await send(other, "POST", `/v1/friend-requests/${request.id}/actions`, { requestId: request.id, action: "accept" });
    await send(other, "GET", "/v1/friendships");
    const id: string = (await send(me, "GET", "/v1/friendships")).items[0].id;
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    const messages = `/v1/friendships/${id}/messages`;
    const consent = `/v1/friendships/${id}/call-consent`;
    for (const user of [me, other]) await send(user, "POST", messages, { friendshipId: id, text: "hello" });
    await send(me, "GET", messages);
    await send(me, "GET", "/v1/me/call-settings");
    await send(me, "PUT", "/v1/me/call-settings", { receiveCalls: true, quietHours: null });
    for (const user of [me, other]) {
      await send(user, "PUT", consent, { friendshipId: id, enabled: true });
      await send(user, "GET", consent);
    }
    const callId: string = (await send(me, "POST", "/v1/calls", { friendshipId: id })).id;
    // A ring is delivered only while it is live, so both hints must arrive before the call is accepted.
    await expect.poll(eventTypes).toContain("call.ringing");
    await expect.poll(pushKinds).toContain("call.ringing");
    await send(other, "GET", `/v1/calls/${callId}`);
    await send(other, "POST", `/v1/calls/${callId}/actions`, { callId, action: "accept" });
    for (const user of [me, other]) {
      const { token } = await send(user, "POST", `/v1/calls/${callId}/token`);
      replies.push(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
    }
    await send(me, "POST", `/v1/calls/${callId}/actions`, { callId, action: "end" });
    await send(me, "GET", `/v1/calls/${callId}`);
    await send(me, "POST", "/v1/reports", { targetAccountId: other.accountId, context: "call", category: "other", callId });
    await send(me, "POST", "/v1/blocks", { accountId: other.accountId });
  }

  it("is in no own-profile, other-profile or discovery response", async () => {
    const me = await register("date_viewer");
    const other = await register("date_other");
    const authorization = `Bearer ${me.sessionToken}`;
    for (const user of [me, other]) {
      const saved = await app.inject({ method: "PUT", url: "/v1/me/profile",
        headers: { authorization: `Bearer ${user.sessionToken}` }, payload: { interests: [], languages: ["en"] } });
      expect(saved.statusCode).toBe(200);
    }
    const dated = await db.pool.query("UPDATE accounts SET created_at = $1, email_confirmed_at = $2",
      [`${MARKER}T03:04:05Z`, `${EMAIL_MARKER}T03:04:05Z`]);
    expect(dated.rowCount).toBe(2);

    const own = await app.inject({ method: "GET", url: "/v1/me/profile", headers: { authorization } });
    const theirs = await app.inject({ method: "GET", url: `/v1/profiles/${other.accountId}`, headers: { authorization } });
    const discovery = await app.inject({ method: "GET", url: "/v1/discovery?languages=en", headers: { authorization } });
    const updated = await app.inject({ method: "PUT", url: "/v1/me/profile", headers: { authorization },
      payload: { interests: [], languages: ["en"] } });
    // The other account is really in the page, so the checks below look at a card and not at an empty list.
    expect(DiscoveryPage.parse(discovery.json()).items.map((item) => item.accountId)).toEqual([other.accountId]);
    for (const response of [own, theirs, discovery, updated]) {
      expect(response.statusCode).toBe(200);
      expect(response.body).not.toMatch(/created_?at/i);
      expect(response.body).not.toContain(MARKER);
      replies.push(response.body);
    }

    await watch(me);
    await watch(other);
    await journey(me, other);
    // Delivery runs after the replies: wait for the last hints, so that the search below has something to search.
    await expect.poll(eventTypes).toEqual(expect.arrayContaining(
      ["friend.request.received", "chat.message", "call.accepted", "call.ended", "block.applied"]));
    await expect.poll(pushKinds).toEqual(expect.arrayContaining(["friend.request.received", "chat.message"]));
    expect(logs.join("")).toContain("/v1/calls/:callId/token");
    for (const text of [...replies, ...events, ...pushes, ...logs]) {
      expect(text).not.toContain(MARKER);
      expect(text).not.toContain(EMAIL_MARKER);
      expect(text).not.toMatch(/email_?confirmed/i);
    }
  });
});
