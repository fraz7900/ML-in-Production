// T-034 S1, acceptance test 3: the account creation date is stored but never leaves the server in a profile or discovery
// response (PROJECT.md privacy rule).
// T-041 S4a (D-252): the email confirmation time too. The second test walks friend requests, chat, call settings, the v1, v2
// and v3 consent routes, sockets of all three protocols, a finished, a missed and a declined call with its token, refusals, a
// report and a block. It searches their replies, events, pushes, log lines and the kept report row. Not walked: auth after
// registration, practice calls, the webhook and staff tools.
import { randomUUID } from "node:crypto";

import { DiscoveryPage, RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { EVENT_PROTOCOL, EVENT_PROTOCOL_V2, EVENT_PROTOCOL_V3 } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

// A date no random id or token can spell, so finding it in a body means the column leaked under any key.
const MARKER = "1999-01-02";
const EMAIL_MARKER = "1998-03-04";
// Each date as a day, as a Date prints it and as a number (seconds or milliseconds), and the column under any spelling.
const FORMS = [MARKER, EMAIL_MARKER].flatMap((day) => [new RegExp(day), new RegExp(new Date(`${day}T03:04:05Z`).toDateString().slice(4)),
  new RegExp(String(Date.parse(`${day}T03:04:05Z`) / 1000))]).concat(/email_?confirmed/i);
// The text itself and every base64 run in it, decoded.
const views = (text: string) => [text, ...[/[A-Za-z0-9_-]{16,}/g, /[A-Za-z0-9+/]{16,}/g].flatMap((runs) => text.match(runs) ?? [])
  .map((run) => Buffer.from(run, "base64").toString("latin1"))];
const leaks = (text: string) => views(text).some((view) => FORMS.some((form) => form.test(view)));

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
    app = buildApp({ ...db, config: { ...db.config, CONSENT_V3_ENABLED: true }, media: roomStub().media,
      log: (line) => logs.push(line), push: { standard: push, voip: push } });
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

  // Every reply must succeed, or be the refusal that is expected here; its headers are searched like its body.
  async function send(user: User | undefined, method: "GET" | "POST" | "PUT", url: string, payload?: object,
    expected: { status?: number; headers?: Record<string, string> } = {}) {
    const response = await app.inject({ method, url, ...(payload ? { payload } : {}),
      headers: { ...(user ? { authorization: `Bearer ${user.sessionToken}` } : {}), ...expected.headers } });
    if (expected.status) expect(response.statusCode, `${method} ${url}: ${response.body}`).toBe(expected.status);
    else expect(response.statusCode, `${method} ${url}: ${response.body}`).toBeLessThan(300);
    replies.push(response.body, JSON.stringify(response.headers));
    return response.body ? response.json() : undefined;
  }

  const protocolEvents = new Set<string>();
  async function watch(user: User, protocol: string = EVENT_PROTOCOL) {
    const socket = new WebSocket(`${origin}/v1/events`, [protocol, user.sessionToken]);
    sockets.push(socket);
    socket.addEventListener("message", (event) => {
      events.push(String(event.data));
      protocolEvents.add(`${protocol} ${(JSON.parse(String(event.data)) as { type: string }).type}`);
    });
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
  }

  const eventTypes = () => events.map((event) => JSON.parse(event).type);
  const pushKinds = () => pushes.map((push) => JSON.parse(push).kind);

  // Consent over the v2 and v3 routes, with one refusal of each.
  async function consentRoutes(me: User, other: User, id: string) {
    const [v2, v3] = [`/v2/friendships/${id}/call-consent`, `/v3/friendships/${id}/call-consent`];
    const offer = await send(me, "GET", v2);
    await send(me, "POST", `${v2}/confirm`, { receipt: offer.receipt });
    await send(me, "POST", `${v2}/confirm`, { receipt: `${offer.receipt.slice(0, -4)}AAAA` }, { status: 409 });
    const writer = randomUUID();
    const read = await send(other, "GET", v3, undefined, { headers: { "consent-writer": writer } });
    await send(other, "POST", `${v3}/confirm`, { receipt: read.offer.receipt });
    const write = { friendshipId: id, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: read.offer.ownVersion, era: read.offer.era };
    await send(other, "PUT", v3, write);
    await send(other, "PUT", v3, { ...write, op: randomUUID() }, { status: 409 });
    await send(me, "PUT", v2, { friendshipId: id, enabled: true });
    await expect.poll(pushKinds).toContain("consent.mutual");
  }

  // A ring that runs out, persisted by a late accept, and a call that is declined.
  async function unanswered(me: User, other: User, third: User, id: string) {
    const missed: string = (await send(me, "POST", "/v1/calls", { friendshipId: id })).id;
    await send(third, "GET", `/v1/calls/${missed}`, undefined, { status: 404 });
    await db.pool.query(`UPDATE calls SET created_at = clock_timestamp() - interval '1 minute',
      ring_expires_at = clock_timestamp() - interval '1 second' WHERE id = $1`, [missed]);
    await send(other, "POST", `/v1/calls/${missed}/actions`, { callId: missed, action: "accept" }, { status: 409 });
    await expect.poll(pushKinds).toContain("call.missed");
    const declined: string = (await send(me, "POST", "/v1/calls", { friendshipId: id })).id;
    await send(me, "POST", `/v1/calls/${declined}/token`, undefined, { status: 403 });
    await send(other, "POST", `/v1/calls/${declined}/actions`, { callId: declined, action: "decline" });
  }

  // Friend requests, chat, settings, consent, the calls, a report and a block, through every reply.
  async function journey(me: User, other: User, third: User) {
    const ask = { to: other.accountId, introPromptId: "new_here" };
    const first = await send(me, "POST", "/v1/friend-requests", ask);
    await send(me, "POST", "/v1/friend-requests", ask, { status: 409 });
    await send(me, "POST", `/v1/friend-requests/${first.id}/actions`, { requestId: first.id, action: "cancel" });
    const unwanted = await send(third, "POST", "/v1/friend-requests", ask);
    await send(other, "POST", `/v1/friend-requests/${unwanted.id}/actions`, { requestId: unwanted.id, action: "decline" });
    const request = await send(me, "POST", "/v1/friend-requests", ask);
    await send(other, "GET", "/v1/friend-requests");
    await send(other, "POST", `/v1/friend-requests/${request.id}/actions`, { requestId: request.id, action: "accept" });
    await send(other, "GET", "/v1/friendships");
    await expect.poll(pushKinds).toContain("friend.request.accepted");
    const id: string = (await send(me, "GET", "/v1/friendships")).items[0].id;
    await send(me, "POST", "/v1/calls", { friendshipId: id }, { status: 409 }); // not warmed up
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
    await consentRoutes(me, other, id);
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
    await unanswered(me, other, third, id);
    await send(undefined, "GET", "/v1/me/profile", undefined, { status: 401 });
    await send(me, "GET", "/v1/catalog");
    await send(me, "POST", "/v1/reports", { targetAccountId: other.accountId, context: "call", category: "other", callId });
    await send(me, "POST", "/v1/blocks", { accountId: other.accountId });
    await send(me, "GET", `/v1/profiles/${other.accountId}`, undefined, { status: 404 });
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
      // Either time in any form (F-T-041-711, F-T-041-724).
      expect(leaks(response.body)).toBe(false);
    }
  });

  it("the search finds either time in every form", () => {
    for (const day of [MARKER, EMAIL_MARKER]) {
      const at = new Date(`${day}T03:04:05Z`);
      for (const text of [at.toISOString(), String(at.getTime()), String(at.getTime() / 1000), at.toDateString(),
        Buffer.from(JSON.stringify({ a: at })).toString("base64url"), Buffer.from(JSON.stringify({ a: at.getTime() })).toString("base64")]) {
        expect(leaks(text), text).toBe(true);
      }
    }
    expect(leaks('{"emailConfirmedAt":null}')).toBe(true);
  });

  it("shows in no reply, event, push, log line or kept report of the friend journey", async () => {
    const [me, other, third] = [await register("walk_me"), await register("walk_other"), await register("walk_third")];
    for (const user of [me, other, third]) await send(user, "PUT", "/v1/me/profile", { interests: [], languages: ["en"] });
    await db.pool.query("UPDATE accounts SET created_at = $1, email_confirmed_at = $2", [`${MARKER}T03:04:05Z`, `${EMAIL_MARKER}T03:04:05Z`]);
    for (const user of [me, other]) await watch(user);
    await watch(me, EVENT_PROTOCOL_V2);
    await watch(other, EVENT_PROTOCOL_V3);
    await journey(me, other, third);
    // Delivery runs after the replies: wait for the last hints, so that the search below has something to search.
    await expect.poll(eventTypes).toEqual(expect.arrayContaining(
      ["friend.request.received", "chat.message", "call.accepted", "call.expired", "call.ended", "block.applied"]));
    await expect.poll(() => [...protocolEvents]).toEqual(expect.arrayContaining(
      [`${EVENT_PROTOCOL_V2} consent.updated`, `${EVENT_PROTOCOL_V3} consent.updated`]));
    await expect.poll(pushKinds).toEqual(expect.arrayContaining(["friend.request.received", "chat.message"]));
    expect(logs.join("")).toContain("/v1/calls/:callId/token");
    const reports = await db.pool.query<{ row: string }>("SELECT to_jsonb(r)::text AS row FROM reports r");
    expect(reports.rowCount).toBe(1);
    expect([...replies, ...events, ...pushes, ...logs, reports.rows[0]!.row].filter(leaks)).toEqual([]);
  }, 60_000);
});
