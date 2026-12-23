// Review probe, T-041 S4a round 1. Copy into services/backend/src/ to run. Property check: the replies, events and pushes that the
// journey in account-created-at-privacy.test.ts does not reach (v2 and v3 consent, v2 and v3 sockets, the accepted, mutual and missed
// pushes, refusals) do not carry accounts.email_confirmed_at either. Every path asserts that it was reached.
import { randomUUID } from "node:crypto";

import { RegisterResponse } from "@yaarian/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp, startServer } from "./app.js";
import { EVENT_PROTOCOL_V2, EVENT_PROTOCOL_V3 } from "./delivery.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

const TIME = "1998-03-04T03:04:05.000Z";
const FORMS = [/1998-03-0[345]/, /Mar 0?[345] 1998/, new RegExp(String(Date.parse(TIME) / 1000)), /email.{0,2}confirmed/i, /confirmed.{0,2}at"/i];
// The text itself and every base64 run in it, decoded.
const views = (text: string) => [text, ...(text.match(/[A-Za-z0-9_-]{16,}/g) ?? []).map((run) => Buffer.from(run, "base64url").toString("latin1"))];
const leaks = (text: string) => views(text).some((view) => FORMS.some((form) => form.test(view)));

describe.skipIf(skipDbTests)("email confirmation time on the paths the journey skips", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let origin: string;
  const sockets: WebSocket[] = [];
  const [events, pushes, logs, replies]: [string[], string[], string[], string[]] = [[], [], [], []];
  const seen = new Set<string>();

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

  async function user(handle: string) {
    const r = await app.inject({ method: "POST", url: "/v1/accounts", payload: { installId: randomUUID(), handle,
      clientVersion: "1.0.0", acceptedTermsVersion: "2026-12-16", declaredAdult: true } });
    expect(r.statusCode).toBe(201);
    const who = RegisterResponse.parse(r.json());
    await db.pool.query("UPDATE accounts SET email_confirmed_at = $2 WHERE id = $1", [who.accountId, TIME]);
    return who;
  }
  type User = Awaited<ReturnType<typeof user>>;
  async function send(who: User | undefined, method: "GET" | "POST" | "PUT", url: string, status: number, payload?: object, headers = {}) {
    const r = await app.inject({ method, url, ...(payload ? { payload } : {}),
      headers: { ...(who ? { authorization: `Bearer ${who.sessionToken}` } : {}), ...headers } });
    expect(r.statusCode, `${method} ${url}: ${r.body}`).toBe(status);
    replies.push(r.body, JSON.stringify(r.headers));
    seen.add(`${method} ${url.replace(/(freq|fshp|call|acct)_[A-Za-z0-9_-]+/g, ":id")} ${status}`);
    return r.body ? r.json() : undefined;
  }
  async function watch(who: User, protocol: string) {
    const socket = new WebSocket(`${origin}/v1/events`, [protocol, who.sessionToken]);
    sockets.push(socket);
    socket.addEventListener("message", (e) => events.push(`${protocol} ${String(e.data)}`));
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve(), { once: true });
      socket.addEventListener("error", () => reject(new Error("websocket failed")), { once: true });
    });
  }
  const kinds = () => pushes.map((p) => JSON.parse(p).kind);
  const got = (protocol: string, type: string) => events.some((e) => e.startsWith(protocol) && e.includes(`"${type}"`));

  it("the search itself finds the value in every form", () => {
    for (const text of [TIME, String(Date.parse(TIME)), String(new Date(TIME)), "emailConfirmedAt", "email_confirmed_at", `{"confirmedAt":1}`,
      Buffer.from(JSON.stringify({ a: TIME })).toString("base64url")]) expect(leaks(text), text).toBe(true);
  });

  it("carries it nowhere", async () => {
    const [me, other, third] = [await user("probe_me"), await user("probe_other"), await user("probe_third")];
    for (const who of [me, other, third]) await send(who, "PUT", "/v1/me/profile", 200, { interests: [], languages: ["en"] });
    await watch(me, EVENT_PROTOCOL_V2);
    await watch(other, EVENT_PROTOCOL_V3);

    const ask = { to: other.accountId, introPromptId: "new_here" };
    const first = await send(me, "POST", "/v1/friend-requests", 201, ask);
    await send(me, "POST", "/v1/friend-requests", 409, ask);
    await send(me, "POST", `/v1/friend-requests/${first.id}/actions`, 200, { requestId: first.id, action: "cancel" });
    const dead = await send(third, "POST", "/v1/friend-requests", 201, ask);
    await send(other, "POST", `/v1/friend-requests/${dead.id}/actions`, 200, { requestId: dead.id, action: "decline" });
    const request = await send(me, "POST", "/v1/friend-requests", 201, ask);
    await send(other, "POST", `/v1/friend-requests/${request.id}/actions`, 200, { requestId: request.id, action: "accept" });
    await expect.poll(kinds).toContain("friend.request.accepted");
    const id: string = (await send(me, "GET", "/v1/friendships", 200)).items[0].id;
    await send(me, "POST", "/v1/calls", 409, { friendshipId: id }); // not warmed up
    await db.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    for (const who of [me, other]) await send(who, "POST", `/v1/friendships/${id}/messages`, 201, { friendshipId: id, text: "hello" });

    const v2 = `/v2/friendships/${id}/call-consent`;
    const v3 = `/v3/friendships/${id}/call-consent`;
    const offer = await send(me, "GET", v2, 200);
    await send(me, "POST", `${v2}/confirm`, 200, { receipt: offer.receipt });
    await send(me, "POST", `${v2}/confirm`, 409, { receipt: `${offer.receipt.slice(0, -4)}AAAA` });
    const writer = randomUUID();
    const read = await send(other, "GET", v3, 200, undefined, { "consent-writer": writer });
    await send(other, "POST", `${v3}/confirm`, 200, { receipt: read.offer.receipt });
    const write = { friendshipId: id, enabled: true, writer, op: randomUUID(), writeSeq: 1, base: read.offer.ownVersion, era: read.offer.era };
    await send(other, "PUT", v3, 200, write);
    await send(other, "PUT", v3, 409, { ...write, op: randomUUID() });
    await send(me, "PUT", v2, 200, { friendshipId: id, enabled: true });
    await expect.poll(kinds).toContain("consent.mutual");

    // A missed ring (2 s in the test configuration), persisted by a late accept, and a second call that is declined.
    const missed = await send(me, "POST", "/v1/calls", 201, { friendshipId: id });
    await send(third, "GET", `/v1/calls/${missed.id}`, 404);
    await new Promise((resolve) => { setTimeout(resolve, 2_100); });
    await send(other, "POST", `/v1/calls/${missed.id}/actions`, 409, { callId: missed.id, action: "accept" });
    await expect.poll(kinds).toContain("call.missed");
    const declined = await send(me, "POST", "/v1/calls", 201, { friendshipId: id });
    await send(me, "POST", `/v1/calls/${declined.id}/token`, 403);
    await send(other, "POST", `/v1/calls/${declined.id}/actions`, 200, { callId: declined.id, action: "decline" });

    await send(undefined, "GET", "/v1/me/profile", 401);
    await send(me, "GET", "/v1/catalog", 200);
    const { rows: [message] } = await db.pool.query("SELECT id FROM messages WHERE sender = $1", [other.accountId]);
    await send(me, "POST", "/v1/reports", 204,
      { targetAccountId: other.accountId, context: "chat", category: "other", messageId: message.id, text: "a report" });
    await send(me, "POST", "/v1/blocks", 204, { accountId: other.accountId });
    await send(me, "GET", `/v1/profiles/${other.accountId}`, 404);

    await expect.poll(() => got(EVENT_PROTOCOL_V2, "consent.updated")).toBe(true);
    await expect.poll(() => got(EVENT_PROTOCOL_V3, "consent.updated")).toBe(true);
    await expect.poll(() => got(EVENT_PROTOCOL_V2, "call.expired")).toBe(true);
    // The kept report: every column of the row, as staff would read it.
    const reports = await db.pool.query("SELECT to_jsonb(r)::text AS row FROM reports r");
    expect(reports.rowCount).toBe(1);
    expect(leaks(reports.rows[0].row)).toBe(false);
    console.log(JSON.stringify({ seen: [...seen], pushes: [...new Set(kinds())],
      events: [...new Set(events.map((e) => `${e.split(" ")[0]} ${JSON.parse(e.slice(e.indexOf(" ") + 1)).type}`))],
      counts: [replies.length, events.length, pushes.length, logs.length], report: Object.keys(JSON.parse(reports.rows[0].row)) }));
    expect([...replies, ...events, ...pushes, ...logs].filter(leaks)).toEqual([]);
  }, 60_000);
});
