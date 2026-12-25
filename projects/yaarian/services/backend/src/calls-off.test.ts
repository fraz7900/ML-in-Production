// T-051 J2a: friend calls have a switch at the server. Off means no new call, no accept, no room, no token, no push and
// no ring; what protects goes on. The routes are taken from the server itself, so a new one has to be named here.
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";

import { newOpaqueId } from "@yaarian/shared";
import type { HTTPMethods, InjectOptions } from "fastify";
import pg from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp } from "./app.js";
import { mustEndPasses } from "./calls/must-end.js";
import { expireRingingCalls, lockCall, reconcileAcceptedCalls } from "./calls/routes.js";
import { readConfig } from "./config.js";
import { change, Delivery } from "./delivery.js";
import { RateLimiter } from "./limits.js";
import { idleMedia } from "./pair-lock-harness.js";
import { roomDecision } from "./rooms/eligibility.js";
import type { Services } from "./services.js";
import { callPeople, type Person, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const routes: Array<{ method: HTTPMethods; url: string }> = [];
vi.mock("fastify", async (original) => {
  const real = await original<typeof import("fastify")>();
  return { ...real, default: (options: object) => {
    const app = real.default(options);
    app.addHook("onRoute", (route) => {
      for (const method of [route.method].flat()) routes.push({ method, url: route.url });
    });
    return app;
  } };
});

// Every route of the server. A new one is added here, after a look at whether it can lead to a room, a token or a ring.
const ROUTES = [
  "DELETE /v1/account", "DELETE /v1/session", "GET /health", "GET /healthz", "GET /readyz", "GET /v1/account/status",
  "GET /v1/calls/:callId", "GET /v1/catalog", "GET /v1/discovery", "GET /v1/events", "GET /v1/friend-requests",
  "GET /v1/friendships", "GET /v1/friendships/:id/call-consent", "GET /v1/friendships/:id/messages",
  "GET /v1/me/call-settings", "GET /v1/me/practice", "GET /v1/me/profile", "GET /v1/profiles/:accountId",
  "GET /v1/talk-requests", "GET /v1/talk-requests/:id", "GET /v2/friendships/:id/call-consent", "POST /v1/accounts",
  "POST /v1/blocks", "POST /v1/calls", "POST /v1/calls/:callId/actions", "POST /v1/calls/:callId/token",
  "POST /v1/friend-requests", "POST /v1/friend-requests/:id/actions", "POST /v1/friendships/:id/messages",
  "POST /v1/reports", "POST /v1/session/renew", "POST /v1/talk-requests", "POST /v1/talk-requests/:id/actions",
  "POST /v2/friendships/:id/call-consent/confirm", "PUT /v1/friendships/:id/call-consent", "PUT /v1/me/call-settings",
  "PUT /v1/me/practice", "PUT /v1/me/profile", "PUT /v2/friendships/:id/call-consent",
];

describe.skipIf(skipDbTests)("T-051 J2a friend calls switched off (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let on: ReturnType<typeof buildApp>;
  let off: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  let offPeople: ReturnType<typeof callPeople>;
  // What reached the other person or LiveKit.
  const made: string[] = [];
  const rooms = new Map<string, { nonce: string; sid: string }>();
  const media: Services["media"] = { ...idleMedia,
    probe: async (id) => rooms.get(id) ?? null,
    open: async (id, nonce) => { made.push("room"); rooms.set(id, { nonce, sid: `RM_${nonce}` }); return `RM_${nonce}`; },
  };
  const push = {
    standard: async (_account: string, payload: { kind: string }) => { if (payload.kind.startsWith("call.")) made.push("push"); },
    voip: async () => { made.push("voip"); },
  };
  const config = (friendCalls: boolean) => ({ ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60, FRIEND_CALLS_ENABLED: friendCalls });

  beforeAll(async () => {
    suite = await isolatedDatabase();
    const app = (friendCalls: boolean) => buildApp({ config: config(friendCalls), pool: suite.pool,
      redisPrefix: suite.redisPrefix, media, push });
    on = app(true);
    off = app(false);
    await Promise.all([on.ready(), off.ready()]);
    people = callPeople(on, suite.pool);
    offPeople = callPeople(off, suite.pool);
  }, 30_000);
  beforeEach(() => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
    const send = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(function (this: Delivery, accounts, body, ...rest) {
      if (body.type === "call.ringing") made.push("ring");
      return send.call(this, accounts, body, ...rest);
    });
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    await practiceSwitch(false);
    await suite.pool.query("DELETE FROM room_cleanup; DELETE FROM room_provisioning");
    await suite.pool.query("UPDATE calls SET state = 'ended', ended_at = clock_timestamp(), end_kind = 'hangup' WHERE kind = 'practice' AND state = 'accepted'");
    await suite.pool.query("UPDATE calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
  });
  afterAll(async () => { await on?.close(); await off?.close(); await suite?.close(); }, 20_000);

  async function practiceSwitch(enabled: boolean) {
    await suite.pool.query("UPDATE call_kind_switches SET enabled = $1 WHERE kind = 'practice'", [enabled]);
  }
  const row = async (call: TestCall) => (await suite.pool.query<{ state: string }>(
    "SELECT state FROM calls WHERE id = $1", [call.id])).rows[0]!.state;
  const token = (app: typeof off, by: Person, callId: string) => app.inject({ method: "POST", url: `/v1/calls/${callId}/token`,
    headers: { authorization: `Bearer ${by.sessionToken}` } });
  const reply = (sent: { statusCode: number; json: () => unknown }) => [sent.statusCode, sent.json()];
  const told: Array<{ type?: string; callId?: string }> = [];
  const services = (friendCalls: boolean) => ({ pool: suite.pool, config: config(friendCalls), media,
    warnRoomCleanup: () => undefined, delivery: {
      event: async (_accounts: string[], body: { type?: string }) => { told.push(body); },
      standard: () => { made.push("push"); },
    } }) as unknown as Services;

  it("refuses a new call with one answer and the same statements for every id, before anything about a pair", async () => {
    const [caller, friend] = [await people.person(), await people.person()];
    const friendshipId = await people.enabled(caller, friend);
    const [other, blocker] = [await people.person(), await people.person()];
    const blockedId = await people.enabled(other, blocker);
    await people.block(blocker, other);
    const strangers = await people.enabled(await people.person(), await people.person());
    const asked: string[] = [];
    const query = pg.Client.prototype.query;
    vi.spyOn(pg.Client.prototype, "query").mockImplementation(function (this: pg.Client, ...args: unknown[]) {
      asked.push(typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text);
      return (query as (...all: unknown[]) => never).apply(this, args);
    } as never);
    // What the setup sends goes out behind its replies, and reads too: wait until the database is quiet.
    await expect.poll(async () => {
      asked.length = 0;
      await new Promise((resolve) => setTimeout(resolve, 300));
      return asked.length;
    }, { timeout: 10_000 }).toBe(0);
    made.length = 0;
    const seen: Array<{ answer: unknown; statements: string[] }> = [];
    for (const [by, id] of [[caller, friendshipId], [other, blockedId], [caller, strangers], [caller, newOpaqueId("fshp")]] as const) {
      asked.length = 0;
      seen.push({ answer: reply(await offPeople.send("POST", "/v1/calls", by, { friendshipId: id })), statements: [...asked] });
    }
    for (const one of seen) expect(one).toEqual({ answer: [409, { error: "conflict" }], statements: seen[0]!.statements });
    expect(seen[0]!.statements.join("\n")).not.toMatch(/friendships|consents|blocks|\bcalls\b/);
    expect(made).toEqual([]);
  });

  it("refuses to accept a ring from before the switch, and to repeat an accept, and makes no room", async () => {
    const ringing = await people.friendCall("ringing");
    const accepted = await people.friendCall("accepted");
    made.length = 0;
    for (const call of [ringing, accepted]) {
      expect(reply(await offPeople.action(call.callee, call.id, "accept"))).toEqual([409, { error: "not_accepted" }]);
    }
    expect(await row(ringing)).toBe("ringing");
    expect(made).toEqual([]);
  });

  it("gives no token, asks LiveKit nothing for it, and refuses the join", async () => {
    const call = await people.friendCall("accepted");
    expect((await token(on, call.caller, call.id)).statusCode).toBe(200);
    const probe = vi.spyOn(media, "probe");
    for (const by of [call.caller, call.callee]) {
      expect(reply(await token(off, by, call.id))).toEqual([403, { error: "not_accepted" }]);
    }
    expect(probe).not.toHaveBeenCalled();
    const join = await change(suite.pool, async (db) => {
      const locked = (await lockCall(db, call.id))!;
      return roomDecision(db, services(false), "join", { ...locked, callState: locked.call.state, requesterIsParticipant: true });
    });
    expect(join).toEqual({ eligible: false, reason: "kind_disabled" });
  });

  it("makes no room for an accepted call whose room is still missing", async () => {
    const call = await people.friendCall("accepted");
    await suite.pool.query("UPDATE calls SET room_ready_at = NULL, room_retry_at = clock_timestamp() WHERE id = $1", [call.id]);
    made.length = 0;
    await reconcileAcceptedCalls(services(false));
    expect(made).toEqual([]);
    expect((await suite.pool.query("SELECT 1 FROM room_provisioning WHERE call_id = $1", [call.id])).rowCount).toBe(0);
  });

  it.each([
    ["ringing", "decline", "callee", "declined"],
    ["ringing", "cancel", "caller", "cancelled"],
    ["accepted", "end", "callee", "ended"],
  ] as const)("still lets a %s call be left by %s", async (state, name, who, after) => {
    const call = await people.friendCall(state);
    expect((await offPeople.action(call[who], call.id, name)).statusCode).toBe(200);
    expect(await row(call)).toBe(after);
  });

  it("lets a ring run out with no missed-call push", async () => {
    const call = await people.friendCall("ringing");
    await people.ringOut(suite.pool, call.id);
    made.length = 0;
    told.length = 0;
    // Again until it has it: the sweep skips a row that the ring's own delivery still holds.
    await expect.poll(async () => { await expireRingingCalls(services(false)); return row(call); }).toBe("expired");
    await expect.poll(() => told.map((event) => event.type)).toContain("call.expired");
    expect(made).toEqual([]);
  });

  it("ends friend calls in the loop when they are off, and leaves practice, which is on", async () => {
    await practiceSwitch(true);
    const ringing = await people.friendCall("ringing");
    const accepted = await people.friendCall("accepted");
    const practice = await people.practiceCall();
    await mustEndPasses(services(true), new AbortController().signal)();
    expect([await row(ringing), await row(accepted), await row(practice)]).toEqual(["ringing", "accepted", "accepted"]);
    await mustEndPasses(services(false), new AbortController().signal)();
    expect([await row(ringing), await row(accepted), await row(practice)]).toEqual(["ended", "ended", "accepted"]);
  });

  it("ends practice calls in the loop when practice is off, and leaves friend calls, which are on", async () => {
    const accepted = await people.friendCall("accepted");
    const practice = await people.practiceCall();
    await mustEndPasses(services(true), new AbortController().signal)();
    expect([await row(accepted), await row(practice)]).toEqual(["accepted", "ended"]);
  });

  // Each route, asked by both people with their own ids and every action there is.
  async function askEverything(app: typeof off) {
    const asker = callPeople(app, suite.pool);
    await practiceSwitch(false);
    const [free, ringing, accepted] = [[await people.person(), await people.person()] as const,
      await people.friendCall("ringing"), await people.friendCall("accepted")];
    const freeId = await people.enabled(...free);
    const practice = await people.practiceCall({ roomReadyAt: null, roomNonce: null, roomSid: null });
    const talkId = newOpaqueId("treq");
    const [asking, asked] = [await people.person(), await people.person()];
    await suite.pool.query("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      [[asking.accountId, asked.accountId]]);
    await suite.pool.query(`INSERT INTO talk_requests (id, kind, requester, recipient, language, prompt_id, status, idempotency_key,
      created_at, expires_at) VALUES ($1, 'practice', $2, $3, 'en', 'practice_short', 'pending', $4, now(), now() + interval '1 minute')`,
    [talkId, asking.accountId, asked.accountId, randomUUID()]);
    const worlds = [
      { pair: free, friendshipId: freeId, callId: newOpaqueId("call") },
      { pair: [ringing.caller, ringing.callee] as const, friendshipId: ringing.friendshipId!, callId: ringing.id },
      { pair: [accepted.caller, accepted.callee] as const, friendshipId: accepted.friendshipId!, callId: accepted.id },
      { pair: [practice.caller, practice.callee] as const, friendshipId: freeId, callId: practice.id },
      { pair: [asking, asked] as const, friendshipId: freeId, callId: newOpaqueId("call") },
    ];
    const all = [...new Map(routes.map((route) => [`${route.method} ${route.url}`, route])).values()];
    const tokens: string[] = [];
    made.length = 0;
    // Sign-out and deletion would end the keys, and a block would take the friendship away. The token routes go first,
    // while the calls of this script still run.
    const script = all.filter(({ method, url }) => method !== "DELETE" && url !== "/v1/blocks")
      .sort((a, b) => Number(b.url.endsWith("/token")) - Number(a.url.endsWith("/token")));
    for (const route of script) {
      for (const { pair, friendshipId, callId } of worlds) {
        const url = route.url.replace(/:(\w+)/g, (_, name: string) => name === "callId" ? callId
          : name === "accountId" ? pair[1].accountId : route.url.includes("talk") ? talkId
            : route.url.includes("friend-requests") ? newOpaqueId("freq") : friendshipId);
        const bodies: InjectOptions["payload"][] = route.url.endsWith("/token") || route.method === "GET" ? [undefined]
          : [{ friendshipId }, { friendshipId, enabled: true }, { requestId: talkId, action: "accept" },
            ...["accept", "decline", "cancel", "end"].map((name) => ({ callId, action: name }))];
        // The callee first: its accept comes before the caller's cancel.
        for (const by of [pair[1], pair[0]]) {
          for (const body of bodies) {
            const sent = await asker.send(route.method, url, by, body as object | undefined);
            if (sent.statusCode < 300 && sent.body.includes("\"token\"")) tokens.push(url);
          }
        }
      }
    }
    // What is pushed goes out behind the reply.
    await new Promise((resolve) => setTimeout(resolve, 500));
    return { asked: all.map((route) => `${route.method} ${route.url}`).sort(), tokens, made: [...made] };
  }

  it("has a script that reaches a room, a token and a ring while calls are on", async () => {
    const seen = await askEverything(on);
    expect(seen.tokens.length).toBeGreaterThan(0);
    expect(seen.made).toEqual(expect.arrayContaining(["room", "voip", "ring"]));
  });

  it("leads from no route to a room, a token or a ring with both kinds off", async () => {
    const seen = await askEverything(off);
    expect(seen.tokens).toEqual([]);
    expect(seen.made).toEqual([]);
    expect(seen.asked).toEqual(ROUTES);
  });
});

describe("T-051 J2a: the friend-calls setting", () => {
  const deployed = (DEPLOY_ENV: string) => ({
    DEPLOY_ENV, DATABASE_URL: "postgresql://127.0.0.1:1/example", REDIS_URL: "redis://127.0.0.1:1", CONSENT_ERA: "1",
    LIVEKIT_API_KEY: "example", LIVEKIT_API_SECRET: "x".repeat(32), DISCOVERY_CURSOR_SECRET: "x".repeat(32), // pragma: allowlist secret
    LIVEKIT_URL: "wss://voice.example.com", LIVEKIT_WEBHOOK_ENABLED: "true", LIVEKIT_ROOM_SCOPE: "exclusive",
    INVITATION_REQUIRED: "false",
  });

  it.each(["development", "test"])("is on when unsaid in %s", (DEPLOY_ENV) => {
    expect(readConfig({ DEPLOY_ENV })).toMatchObject({ FRIEND_CALLS_ENABLED: true, friendCallsSettingMissing: false });
    expect(readConfig({ DEPLOY_ENV, FRIEND_CALLS_ENABLED: "false" }).FRIEND_CALLS_ENABLED).toBe(false);
    expect(() => readConfig({ DEPLOY_ENV, FRIEND_CALLS_ENABLED: "no" })).toThrow();
  });

  it.each(["staging", "production"])("is off and marked missing when unsaid in %s", (DEPLOY_ENV) => {
    expect(readConfig(deployed(DEPLOY_ENV))).toMatchObject({ FRIEND_CALLS_ENABLED: false, friendCallsSettingMissing: true });
    for (const said of ["true", "false"]) {
      expect(readConfig({ ...deployed(DEPLOY_ENV), FRIEND_CALLS_ENABLED: said }))
        .toMatchObject({ FRIEND_CALLS_ENABLED: said === "true", friendCallsSettingMissing: false });
    }
  });

  it.each(["staging", "production"])("stops the start of %s with a fixed code when unsaid", (DEPLOY_ENV) => {
    const start = (extra: Record<string, string>) => spawnSync(process.execPath, ["--import", "tsx", "src/index.ts"], {
      cwd: fileURLToPath(new URL("..", import.meta.url)), encoding: "utf8", timeout: 20_000,
      env: { PATH: process.env.PATH, ...deployed(DEPLOY_ENV), PORT: "0", ...extra } });
    expect(start({})).toMatchObject({ status: 1, stdout: "", stderr: "friend_calls_setting_required\n" });
    // Said, it gets past this rule and fails at the database, which is not there.
    expect(start({ FRIEND_CALLS_ENABLED: "false" }).stderr).toBe("startup_failed\n");
  }, 45_000);
});
