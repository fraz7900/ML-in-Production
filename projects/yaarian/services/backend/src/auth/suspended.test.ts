// T-053 S1a (F-T-033-207): the app erases its key on our own 401, so a suspended or banned account gets 403 `suspended`
// and 401 only means that the sign-in is over. Every place in the sources that can answer 401 is found by a scan and has
// its own case here: a new place fails the first test until it has one.
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { Call, FriendRequest, TalkRequest } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { RateLimiter } from "../limits.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";
import { capturedLog } from "../test-log-lines.js";
import { roomStub } from "../test-room-media.js";
import { digest } from "./replace.js";
import * as sessionLookup from "./session-lookup.js";
import { person, server, upload, useReceiveSuite } from "../files/test-receive.js";
import { suite } from "../files/test-store.js";

const SOURCES = fileURLToPath(new URL("..", import.meta.url));
// The room service's webhook listener has its own 401 for a bad signature. No account signs in there.
const NOT_AN_ACCOUNT = "rooms/webhook.ts";
// Any line of code that holds the number or a name with UNAUTHORIZED in capitals, comments left out. What the scan cannot
// find: a name that holds neither, and a second use of a constant (only the line with its number is a place).
const THE_SECOND_LOOK = 'if (!(error instanceof HttpError) || error.status !== 401 || tokenHash === undefined) return error;';
const CAN_ANSWER_401 = (line: string, file: string) => /\b401\b|UNAUTHORIZED/.test(line.replace(/^\s*(\*|\/\*).*|(^|\s)\/\/.*/, ""))
  && !(file === "auth/barred.ts" && line.trim() === THE_SECOND_LOOK);
const sites = new Map<string, string>(); // "file#n" -> "file:line"
for (const entry of readdirSync(SOURCES, { recursive: true, encoding: "utf8" })) {
  const file = relative(SOURCES, join(SOURCES, entry));
  if (!file.endsWith(".ts") || file.endsWith(".test.ts") || file === NOT_AN_ACCOUNT) continue;
  readFileSync(join(SOURCES, file), "utf8").split("\n").flatMap((line, at) => CAN_ANSWER_401(line, file) ? [at + 1] : [])
    .forEach((line, n) => sites.set(`${file}#${n + 1}`, `${file}:${line}`));
}

interface Request { method: HTTPMethods; url: string; body?: object }
interface World { me: User; friend: User; other: User; friendship: string; incoming: string; talk: string; ended: string;
  ringing: string; accepted: string }
interface Case {
  site: string;
  request: (w: World) => Request;
  /** The statement before which the account changes; without it, right after the sign-in. */
  before?: RegExp;
  /** The place only reads the session, so only an ended session brings a request to it. */
  sessionOnly?: true;
  /** The line whose stack the reply carries, where the scanned line is a table. */
  thrownBy?: string;
}

const action = (url: (w: World) => string, body: (w: World) => object) => (w: World): Request =>
  ({ method: "POST", url: url(w), body: body(w) });
const get = (url: (w: World) => string) => (w: World): Request => ({ method: "GET", url: url(w) });
const callAction = (id: (w: World) => string, what: string) =>
  action((w) => `/v1/calls/${id(w)}/actions`, (w) => ({ callId: id(w), action: what }));
const answer = (what: string) => action((w) => `/v1/talk-requests/${w.talk}/actions`,
  (w) => ({ requestId: w.talk, action: what }));
const respond = action((w) => `/v1/friend-requests/${w.incoming}/actions`, (w) => ({ requestId: w.incoming, action: "decline" }));

const CASES: Case[] = [
  { site: "friends.ts#1", request: get((w) => `/v1/friendships/${w.friendship}/messages`) },
  { site: "friends.ts#2", request: action(() => "/v1/friend-requests", (w) => ({ to: w.other.accountId, introPromptId: "new_here" })) },
  { site: "friends.ts#3", request: respond },
  { site: "friends.ts#4", request: respond, before: /pg_advisory_xact_lock/ },
  { site: "safety/unfriend.ts#1", request: (w) => ({ method: "DELETE", url: `/v1/friendships/${w.friendship}` }) },
  { site: "safety/routes.ts#1", request: action(() => "/v1/blocks", (w) => ({ accountId: w.other.accountId })) },
  { site: "safety/routes.ts#2", request: action(() => "/v1/reports",
    (w) => ({ targetAccountId: w.other.accountId, context: "profile", category: "harassment" })) },
  { site: "profiles.ts#1", request: get(() => "/v1/me/profile") },
  { site: "profiles.ts#2", request: () => ({ method: "PUT", url: "/v1/me/profile", body: { interests: [], languages: ["en"] } }) },
  { site: "consent/routes.ts#1", request: get(() => "/v1/me/call-settings") },
  { site: "consent/routes.ts#2", request: () => ({ method: "PUT", url: "/v1/me/call-settings",
    body: { receiveCalls: true, quietHours: null } }) },
  { site: "calls/routes.ts#1", request: get((w) => `/v1/calls/${w.ringing}`) },
  { site: "calls/routes.ts#2", request: action(() => "/v1/calls", (w) => ({ friendshipId: w.friendship })) },
  { site: "calls/routes.ts#3", request: callAction((w) => w.ringing, "cancel") },
  { site: "calls/terminal.ts#1", request: callAction((w) => w.ended, "end") },
  { site: "rooms/routes.ts#1", request: (w) => ({ method: "POST", url: `/v1/calls/${w.accepted}/token` }), sessionOnly: true,
    before: /SELECT 1 FROM sessions WHERE token_hash/ },
  { site: "talk/reads.ts#1", request: get(() => "/v1/me/practice") },
  { site: "talk/routes.ts#1", request: action(() => "/v1/talk-requests", (w) => ({ kind: "practice", to: w.other.accountId,
    language: "en", promptId: "practice_together", idempotencyKey: "9f1c0d2e-5b7a-4c3d-8e9f-0a1b2c3d4e5f" })),
  thrownBy: "talk/routes.ts" },
  { site: "talk/routes.ts#2", request: () => ({ method: "PUT", url: "/v1/me/practice", body: { requestsOn: true } }) },
  { site: "talk/accept.ts#1", request: answer("accept") },
  { site: "talk/end.ts#1", request: answer("decline") },
  // A second yes of one who has already said yes; and the check after the call was written.
  { site: "talk/accept.ts#2", request: answer("accept") },
  { site: "calls/practice-start.ts#1", request: answer("accept"), before: /INSERT INTO calls/ },
];
// Renewal reads only the session and is allowed while suspended; the sign-in itself, the socket and the own status
// (only a closing reaches its place: account-status.test.ts) have their own tests, as the deletion of one's own account has
// (delete-account.test.ts): a suspended person may delete. The file store's place has its cases at the end of this file,
// with a server that has a kind of file: no route of the app uses the store yet (T-056 A6).
const ELSEWHERE = ["auth/account-status.ts#1", "auth/delete-account.ts#1", "auth/delete-account.ts#2",
  "auth/delete-account.ts#3", "auth/routes.ts#1", "auth/routes.ts#2", "auth/routes.ts#3", "auth/routes.ts#4",
  "delivery.ts#1", "delivery.ts#2", "delivery.ts#3", "files/store.ts#1"];

it.each([
  'reply.header("link", "https://example.org").code(401);', "if (error.status !== 401) return reply.code(401).send(body);",
  'throw new HttpError(HTTP_STATUS_UNAUTHORIZED, "unauthorized");', 'return send("//x", 401); // why',
])("finds the 401 in %s", (line) => { expect(CAN_ANSWER_401(line, "friends.ts")).toBe(true); });

it("has a case for every place that can answer 401", () => {
  expect([...CASES.map(({ site }) => site), ...ELSEWHERE].sort()).toEqual([...sites.keys()].sort());
});

describe.skipIf(skipDbTests)("T-053 S1a a suspended person keeps the sign-in (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let api: Role;
  let w: World;
  let worlds: Record<string, World>;
  const log = capturedLog();
  const stacks: string[] = [];
  const run = (sql: string, ...values: unknown[]) => suite.pool.query(sql, values);
  const send = (who: User, { method, url, body }: Request, role = api) =>
    s.send(role, method, url, who, body, { "call-view": "2" });
  const answered = async (reply: ReturnType<typeof send>) => {
    const got = await reply;
    return [got.statusCode, got.body === "" ? "" : got.json()];
  };
  const refusal = (status: number, error: string) => [status, { error }];
  const SUSPENDED = refusal(403, "suspended");
  const SIGNED_OUT = refusal(401, "unauthorized");
  const UNSURE = refusal(503, "internal");

  const status = (who: User, value: "active" | "suspended" | "banned") =>
    run("UPDATE accounts SET status = $2, closed_at = NULL WHERE id = $1", who.accountId, value);
  const close = (who: User) => run(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(),
    line_id = COALESCE(line_id, $2), install_hash = NULL, install_id = NULL WHERE id = $1`, who.accountId, randomUUID());
  // Runs `use` with every session of the account gone, then puts them back.
  async function endSessions(who: User) {
    const { rows } = await run("DELETE FROM sessions WHERE account_id = $1 RETURNING row_to_json(sessions) AS row", who.accountId);
    return async () => {
      for (const { row } of rows) await run("INSERT INTO sessions SELECT * FROM json_populate_record(NULL::sessions, $1)", row);
    };
  }

  // `change` runs once, right after the sign-in or before the first statement that matches `before`; `second` runs
  // before the second look, if there is one.
  function between(change: () => Promise<unknown>, before?: RegExp, second?: () => Promise<unknown>) {
    let changed = false;
    const once = async () => { if (!changed) { changed = true; await change(); } };
    const lookup = sessionLookup.lookupSession;
    let looks = 0;
    const lookups = vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
      if (++looks > 1) await second?.();
      const found = await lookup(...args);
      if (looks === 1 && !before) await once();
      return found;
    });
    if (before) {
      const query = Client.prototype.query as (...args: unknown[]) => unknown;
      vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
        const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
        if (changed || !before.test(text)) return query.apply(this, args) as never;
        return once().then(() => query.apply(this, args)) as never;
      } as never);
    }
    return { lookups, happened: () => changed };
  }

  beforeAll(async () => {
    suite = await isolatedDatabase();
    s = new PairLockScenario(suite, {}, roomStub().media, log.log);
    api = s.role("api");
    api.app.addHook("onError", async (_request, _reply, error) => { stacks.push(error.stack ?? ""); });
    const [me, friend, other] = await s.users(3);
    const friendship = await s.callEnabled(me!, friend!);
    await run(`UPDATE accounts SET profile_set = true, interests = '{}', languages = '{en}', practice_requests = true,
      email_confirmed_at = clock_timestamp()`);
    const incoming = FriendRequest.parse((await send(other!,
      { method: "POST", url: "/v1/friend-requests", body: { to: me!.accountId, introPromptId: "new_here" } })).json()).id;
    const ring = async () => Call.parse((await send(me!, { method: "POST", url: "/v1/calls", body: { friendshipId: friendship } })).json()).id;
    const act = (who: User, id: string, what: string) => send(who, callAction(() => id, what)(w));
    const ended = await ring();
    await act(me!, ended, "cancel");
    const accepted = await ring();
    await act(friend!, accepted, "accept");
    // A second pair rings, so that the accepted call stays as it is.
    const [third, fourth] = await s.users(2);
    const second = await s.callEnabled(third!, fourth!);
    const ringing = Call.parse((await send(third!, { method: "POST", url: "/v1/calls", body: { friendshipId: second } })).json()).id;
    // A ring lasts 2 s in tests: this one rings however long the cases take.
    await run("UPDATE calls SET ring_expires_at = now() + interval '1 day' WHERE id = $1", ringing);
    await run("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    // A pair in no call with an open practice request, to answer it; and another whose request has had its yes.
    async function askedPair() {
      const [asker, asked] = await s.users(2);
      await run("UPDATE accounts SET profile_set = true, languages = '{en}', practice_requests = true, email_confirmed_at = now()");
      const sent = await send(asker!, { method: "POST", url: "/v1/talk-requests", body: { kind: "practice",
        to: asked!.accountId, language: "en", promptId: "practice_together", idempotencyKey: randomUUID() } });
      expect(sent.statusCode).toBe(201);
      return { me: asked!, talk: TalkRequest.parse(sent.json()).id };
    }
    const open = await askedPair();
    const answeredPair = await askedPair();
    w = { me: me!, friend: friend!, other: other!, friendship, incoming, ended, accepted, ringing, talk: open.talk };
    expect((await send(answeredPair.me, answer("accept")({ ...w, talk: answeredPair.talk }))).statusCode).toBe(200);
    // The second ringing call's caller stands in for `me` where a live ringing call is needed.
    worlds = { "calls/routes.ts#1": { ...w, me: third! }, "calls/routes.ts#3": { ...w, me: third! },
      "talk/accept.ts#1": { ...w, ...open }, "talk/end.ts#1": { ...w, ...open }, "talk/accept.ts#2": { ...w, ...answeredPair },
      "calls/practice-start.ts#1": { ...w, ...open } };
  });
  afterEach(() => { vi.restoreAllMocks(); stacks.length = 0; });
  afterAll(async () => { await s.finish(); await suite.close(); });

  describe.each(CASES)("$site", ({ site, request, before, sessionOnly, thrownBy }) => {
    const after = [
      { then: "suspended", expected: SUSPENDED },
      { then: "active again", expected: UNSURE },
      { then: "not to be read", expected: UNSURE },
      { then: "closed", expected: SIGNED_OUT },
      { then: "signed out", expected: SIGNED_OUT },
    ];
    it.each(after)("answers for an account that is $then at the second look", async ({ then, expected }) => {
      const world = worlds[site] ?? w;
      let repair: (() => Promise<unknown>) | undefined;
      const cause = async () => { if (sessionOnly) repair = await endSessions(world.me); else await status(world.me, "suspended"); };
      const second = async () => {
        if (then === "not to be read") throw new Error("database gone");
        if (then === "closed") await close(world.me);
        if (then === "signed out") repair ??= await endSessions(world.me);
        else if (sessionOnly) { await repair?.(); repair = undefined; }
        if (then === "suspended") await status(world.me, "suspended");
        if (then === "active again") await status(world.me, "active");
      };
      vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
      const hooks = between(cause, before, second);
      try {
        expect(await answered(send(world.me, request(world)))).toEqual(expected);
        expect(hooks.happened()).toBe(true);
        // The reply came from this place: its line is in the stack of what was thrown first.
        expect(stacks.join("\n")).toContain(thrownBy ?? sites.get(site)!);
      } finally {
        vi.restoreAllMocks();
        await repair?.();
        await status(world.me, "active");
      }
    });
  });

  describe.each(["suspended", "banned"] as const)("a %s person", (value) => {
    it("may renew and sign out, and is told nothing else than that", async () => {
      const [who] = await s.users(1);
      await status(who!, value);
      log.skip();
      const lookups = vi.spyOn(sessionLookup, "lookupSession");
      // Both ways into the sign-in: the viewer of most routes, and the call routes' own.
      for (const url of ["/v1/me/profile", "/v1/calls/call_AAAAAAAAAAAAAAAAAAAAAA"]) {
        expect(await answered(send(who!, { method: "GET", url }))).toEqual(SUSPENDED);
      }
      expect(lookups).toHaveBeenCalledTimes(2);
      expect(await log.refusals(2)).toEqual(["suspended", "suspended"]);
      expect(log.text()).not.toContain(who!.accountId);
      expect((await send(who!, { method: "POST", url: "/v1/session/renew" })).statusCode).toBe(200);
      expect((await send(who!, { method: "DELETE", url: "/v1/session" })).statusCode).toBe(204);
      expect(await answered(send(who!, { method: "POST", url: "/v1/session/renew" }))).toEqual(SIGNED_OUT);
    });
  });

  it("answers 401 to a closed account, on renewal and sign-out too", async () => {
    const [who] = await s.users(1);
    await close(who!);
    for (const [method, url] of [["GET", "/v1/me/profile"], ["POST", "/v1/session/renew"], ["DELETE", "/v1/session"]] as const) {
      expect(await answered(send(who!, { method, url }))).toEqual(SIGNED_OUT);
    }
  });

  // Renewal reads only the session: the one way to a 401 there is that it ends, or runs out, under the request.
  it.each([["ends", "DELETE FROM sessions WHERE account_id = $1"],
    ["runs out", "UPDATE sessions SET expires_at = now() WHERE account_id = $1"]])(
    "answers 401 to a renewal of a suspended person when the session %s under it", async (_name, sql) => {
      const [who] = await s.users(1);
      await status(who!, "suspended");
      between(() => run(sql, who!.accountId), /FOR NO KEY UPDATE/);
      expect(await answered(send(who!, { method: "POST", url: "/v1/session/renew" }))).toEqual(SIGNED_OUT);
    });

  it("never takes the second look for a request that did not sign in", async () => {
    const lookups = vi.spyOn(sessionLookup, "lookupSession");
    const stranger = { ...w.me, sessionToken: w.me.sessionToken.replace(/.{8}$/, "AAAAAAAA") };
    for (const url of ["/v1/me/profile", "/v1/calls/call_AAAAAAAAAAAAAAAAAAAAAA"]) {
      expect(await answered(send(stranger, { method: "GET", url }))).toEqual(SIGNED_OUT);
    }
    // One look each: the sign-in itself.
    expect(lookups).toHaveBeenCalledTimes(2);
    // Only the two HTTP ways into the sign-in set the mark. Which routes let a barred person in: barred-routes.test.ts.
    const uses = (pattern: RegExp) => ["auth/routes.ts", "calls/accept-session.ts", "delivery.ts", "app.ts"]
      .map((file) => readFileSync(join(SOURCES, file), "utf8").match(pattern)?.length ?? 0);
    expect(uses(/markSignedIn\(/g)).toEqual([1, 1, 0, 0]);
  });

  it("refuses a new socket with 403 and closes an open one, without ending the sign-in", async () => {
    const [who] = await s.users(1);
    const { port } = new URL(await api.app.listen({ port: 0, host: "127.0.0.1" }));
    const connect = () => new WebSocket(`ws://127.0.0.1:${port}/v1/events`, ["yaarian.v1", who!.sessionToken]);
    const next = (socket: WebSocket, type: "open" | "close") =>
      new Promise<Event>((resolve) => socket.addEventListener(type, resolve, { once: true }));
    const open = connect();
    await next(open, "open");
    const closed = next(open, "close");
    await status(who!, "suspended");
    expect(((await closed) as CloseEvent).code).toBe(1008);
    log.skip();
    await next(connect(), "close");
    expect(await log.refusals()).toEqual(["suspended"]);
    await status(who!, "active");
    const again = connect();
    await next(again, "open");
    again.close();
  });
});

// The upload's sign-in before the body is a first look; the store's read under its keys is the one that answers 401.
describe.skipIf(skipDbTests)("T-056 A6 the store's 401 takes the second look (requires compose)", () => {
  useReceiveSuite();
  afterEach(() => { vi.restoreAllMocks(); });

  it.each([["suspended", "403 suspended"], ["active again", "503 internal"], ["not to be read", "503 internal"],
    ["closed", "401 unauthorized"], ["signed out", "401 unauthorized"]])(
    "answers for an account that is %s at the second look", async (then, expected) => {
      const { port } = await server();
      const me = await person();
      const session = digest(me.token);
      const lookup = sessionLookup.lookupSession;
      let looks = 0;
      vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
        // The second look of all is the store's, the third the error handler's.
        if (++looks === 2) await suite.pool.query("DELETE FROM sessions WHERE token_hash = $1", [session]);
        if (looks === 3) {
          if (then === "not to be read") throw new Error("database gone");
          if (then !== "signed out") {
            await suite.pool.query("INSERT INTO sessions VALUES ($1, $2, now() + interval '1 day')", [session, me.id]);
          }
          if (then === "suspended") await suite.pool.query("UPDATE accounts SET status = $2 WHERE id = $1", [me.id, then]);
          if (then === "closed") await suite.pool.query(`UPDATE accounts SET status = 'closed', closed_at = now(),
            line_id = COALESCE(line_id, $2), install_hash = NULL, install_id = NULL WHERE id = $1`, [me.id, randomUUID()]);
        }
        return lookup(...args);
      });
      const { status, body } = await upload(port, me, { body: Buffer.alloc(10, 1) }).answer();
      expect([`${status} ${body.error}`, looks]).toEqual([expected, 3]);
    });
});
