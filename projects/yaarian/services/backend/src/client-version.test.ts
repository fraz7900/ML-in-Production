// T-051 H12a: an app that is too old. The routes are taken from the server itself, so a new one is asked too.
import { randomUUID } from "node:crypto";
import { request as httpRequest } from "node:http";

import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp, startServer } from "./app.js";
import { isTooOld, OPEN_TO_OLD_APPS } from "./client-version.js";
import { readConfig } from "./config.js";
import { RateLimiter } from "./limits.js";
import { PairLockScenario, type Role, type User } from "./pair-lock-harness.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const routes = new Set<string>();
vi.mock("fastify", async (original) => {
  const real = await original<typeof import("fastify")>();
  return { ...real, default: (options: object) => {
    const app = real.default(options);
    app.addHook("onRoute", (route) => {
      for (const method of [route.method].flat()) routes.add(`${method} ${route.url}`);
    });
    return app;
  } };
});

const LOWEST = "2.10.3";
// What the machine asks, outside every version.
const HEALTH = ["GET /health", "GET /healthz", "GET /readyz"];
// Written out a second time on purpose: a change of the list in the code has to be made here too.
const OPEN = [
  "DELETE /v1/account",
  "DELETE /v1/friendships/:id",
  "DELETE /v1/session",
  "GET /v1/account/status",
  "GET /v1/calls/:callId",
  "GET /v1/events",
  "GET /v1/friend-requests",
  "GET /v1/friendships",
  "GET /v1/friendships/:id/call-consent",
  "GET /v1/friendships/:id/messages",
  "GET /v1/me/call-settings",
  "GET /v1/me/practice",
  "GET /v1/me/profile",
  "GET /v1/profiles/:accountId",
  "GET /v1/talk-requests",
  "GET /v1/talk-requests/:id",
  "GET /v2/friendships/:id/call-consent",
  "GET /v3/friendships/:id/call-consent",
  "POST /v1/blocks",
  "POST /v1/calls/:callId/actions",
  "POST /v1/calls/:callId/token",
  "POST /v1/friend-requests/:id/actions",
  "POST /v1/reports",
  "POST /v1/session/renew",
  "POST /v1/talk-requests/:id/actions",
  "POST /v2/friendships/:id/call-consent/confirm",
  "POST /v3/friendships/:id/call-consent/confirm",
  "PUT /v1/friendships/:id/call-consent",
  "PUT /v1/me/call-settings",
  "PUT /v1/me/practice",
  "PUT /v2/friendships/:id/call-consent",
  "PUT /v3/friendships/:id/call-consent",
];

describe("T-051 H12a the lowest version", () => {
  it("compares as numbers, part by part", () => {
    for (const [said, lowest, tooOld] of [
      ["1.2.2", "1.2.3", true], ["1.2.3", "1.2.3", false], ["1.2.4", "1.2.3", false],
      ["0.9.9", "0.10.0", true], ["0.10.0", "0.9.9", false], ["1.9.9", "2.0.0", true], ["10.0.0", "9.9.9", false],
    ] as const) expect([said, lowest, isTooOld(said, lowest)]).toEqual([said, lowest, tooOld]);
  });

  it("counts a missing, malformed or doubled header as too old", () => {
    for (const said of [undefined, "", "9.9", "v9.9.9", "09.9.9", "9.9.9-beta", "9.9.9, 9.9.9", ["9.9.9", "9.9.9"]]) {
      expect([said, isTooOld(said, "1.0.0")]).toEqual([said, true]);
    }
  });

  it("is absent or has the form of a version, and anything else stops the start", () => {
    expect(readConfig({ NODE_ENV: "test" }).MIN_CLIENT_VERSION).toBeUndefined();
    expect(readConfig({ NODE_ENV: "test", MIN_CLIENT_VERSION: "1.4.0" }).MIN_CLIENT_VERSION).toBe("1.4.0");
    for (const bad of ["", "1.4", "v1.4.0", " 1.4.0"]) {
      expect(() => readConfig({ NODE_ENV: "test", MIN_CLIENT_VERSION: bad })).toThrow("MIN_CLIENT_VERSION");
    }
  });
});

describe.skipIf(skipDbTests)("T-051 H12a an app that is too old (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let setup: PairLockScenario;
  let gated: PairLockScenario;
  let api: Role;
  let plain: Role;
  const logs: string[] = [];

  beforeAll(async () => {
    suite = await isolatedDatabase();
    setup = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true });
    gated = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true, MIN_CLIENT_VERSION: LOWEST }, undefined,
      (line) => logs.push(line));
    plain = setup.role("plain");
    api = gated.role("gated");
    await Promise.all([plain.app.ready(), api.app.ready()]);
  });
  afterAll(async () => { await gated.finish(); await setup.finish(); await suite.close(); });

  const old = (method: HTTPMethods, url: string, who?: User, payload?: object, headers: Record<string, string> = {}) =>
    gated.send(api, method, url, who, payload, { "client-version": "2.10.2", ...headers });
  const word = (reply: { statusCode: number; body: string }) =>
    reply.statusCode === 403 && reply.body === '{"error":"client_too_old"}';

  // F-T-051-237: an answer that depends on the version is kept by no cache on the way, with a minimum set or not.
  it("marks every answer of a route that an old app is refused, and no other", async () => {
    const marks = async (role: Role, method: HTTPMethods, url: string, version: string) => {
      const scenario = role === api ? gated : setup;
      const { headers } = await scenario.send(role, method, url, undefined, undefined, { "client-version": version });
      return [headers["cache-control"], headers.vary];
    };
    for (const role of [plain, api]) {
      for (const version of ["2.10.2", LOWEST]) {
        expect(await marks(role, "GET", "/v1/catalog", version)).toEqual(["no-store", "Client-Version"]);
        expect(await marks(role, "POST", "/v1/calls", version)).toEqual(["no-store", "Client-Version"]);
      }
      expect((await marks(role, "GET", "/v1/me/profile", "2.10.2"))[1]).toBeUndefined();
    }
  });
  const ask = (role: Role, route: string, headers: Record<string, string> = {}) => {
    const [method, url] = route.split(" ") as [HTTPMethods, string];
    return gated.send(role, method, url.replace(/:\w+/g, "x"), undefined, undefined, headers);
  };

  it("refuses every route of the server but the listed ones", async () => {
    const open: string[] = [];
    for (const route of routes) if (!word(await ask(api, route))) open.push(route);
    expect(open.sort()).toEqual([...HEALTH, ...OPEN].sort());
    expect(routes.size).toBeGreaterThan(35);
    // An entry that no route answers to.
    expect([...OPEN_TO_OLD_APPS].filter((entry) => !routes.has(entry))).toEqual([]);
  });

  it("refuses a route that nobody has thought about, of any version, and leaves an unknown path as it was", async () => {
    const later = buildApp({ ...suite, config: { ...suite.config, MIN_CLIENT_VERSION: LOWEST } });
    later.post("/v1/brand-new", async () => ({}));
    later.get("/v9/brand-new", async () => ({}));
    try {
      await later.ready();
      for (const [method, url] of [["POST", "/v1/brand-new"], ["GET", "/v9/brand-new"]] as const) {
        expect(word(await later.inject({ method, url }))).toBe(true);
      }
      expect((await later.inject({ method: "GET", url: "/v1/nothing-here" })).statusCode).toBe(404);
    } finally {
      await later.close();
    }
  });

  it("lets the lowest version and a newer one in", async () => {
    for (const version of [LOWEST, "2.11.0", "3.0.0"]) {
      expect((await ask(api, "GET /v1/catalog", { "client-version": version })).statusCode).toBe(200);
    }
  });

  it("refuses a header that is sent twice over the network", async () => {
    const app = buildApp({ ...suite, config: { ...suite.config, MIN_CLIENT_VERSION: LOWEST } });
    try {
      const port = await startServer(app, 0);
      const status = (versions: string[]) => new Promise<number | undefined>((resolve, reject) => {
        httpRequest({ host: "127.0.0.1", port, path: "/v1/catalog", headers: { "client-version": versions } },
          (reply) => { reply.resume(); resolve(reply.statusCode); }).on("error", reject).end();
      });
      expect([await status([LOWEST]), await status([LOWEST, LOWEST])]).toEqual([200, 403]);
    } finally {
      await app.close();
    }
  });

  it("reads and writes nothing, and takes nothing from a rate limit", async () => {
    const [me] = await setup.users(1);
    const spies = [vi.spyOn(suite.pool, "query"), vi.spyOn(suite.pool, "connect"), vi.spyOn(api.pool, "query"),
      vi.spyOn(api.pool, "connect"), vi.spyOn(RateLimiter.prototype, "check")];
    const calls = () => spies.reduce((sum, spy) => sum + spy.mock.calls.length, 0);
    expect(word(await old("POST", "/v1/friend-requests", me!, {}))).toBe(true);
    expect(word(await old("POST", "/v1/accounts", undefined, {}))).toBe(true);
    expect(calls()).toBe(0);
    // The same spies do see a request that comes in.
    await gated.send(api, "GET", "/v1/me/profile", me!, undefined, { "client-version": LOWEST });
    expect(calls()).toBeGreaterThan(0);
    vi.restoreAllMocks();
  });

  it("logs the word and the route, and never the version", async () => {
    logs.length = 0;
    await old("GET", "/v1/discovery", undefined, undefined, { "client-version": "1.7.77" });
    await vi.waitFor(() => expect(logs.length).toBeGreaterThan(0));
    expect(JSON.parse(logs[0]!)).toEqual({ method: "GET", route: "/v1/discovery", status: 403,
      error: "client_too_old", duration: expect.any(Number) });
    expect(logs.join("")).not.toContain("1.7.77");
  });

  it("without the setting does not look at the header", async () => {
    for (const route of routes) {
      const none = await ask(plain, route);
      const bad = await ask(plain, route, { "client-version": "not a version" });
      expect([route, word(none), bad.statusCode]).toEqual([route, false, none.statusCode]);
    }
  });

  it("still tells a suspended person with an old app so", async () => {
    const [me] = await setup.users(1);
    await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [me!.accountId]);
    const status = await old("GET", "/v1/account/status", me!);
    expect([status.statusCode, status.json()]).toMatchObject([200, { status: "suspended" }]);
    expect(word(await old("GET", "/v1/discovery", me!))).toBe(true);
  });

  it("lets an old app delete its own account", async () => {
    const [me] = await setup.users(1);
    const gone = await old("DELETE", "/v1/account", me!);
    expect([gone.statusCode, gone.json()]).toEqual([200, { eraseBy: expect.any(String) }]);
  });

  const consentOf = async (id: string, who: User) => (await suite.pool.query(
    "SELECT 1 FROM consents WHERE friendship_id = $1 AND account_id = $2", [id, who.accountId])).rowCount;
  const enabledPair = async () => {
    const [me, friend] = await setup.users(2);
    const id = await setup.callEnabled(me!, friend!);
    expect(await consentOf(id, me!)).toBe(1);
    return { id, me: me! };
  };

  it("lets an old app take a consent back in v1", async () => {
    const { id, me } = await enabledPair();
    const off = await old("PUT", `/v1/friendships/${id}/call-consent`, me, { friendshipId: id, enabled: false });
    expect([off.statusCode, await consentOf(id, me)]).toEqual([200, 0]);
  });

  it("lets an old app take a consent back in v2, with no read before it, and confirm", async () => {
    const { id, me } = await enabledPair();
    const path = `/v2/friendships/${id}/call-consent`;
    const off = await old("PUT", path, me, { friendshipId: id, enabled: false });
    expect([off.statusCode, await consentOf(id, me)]).toEqual([200, 0]);
    expect((await old("POST", `${path}/confirm`, me, { receipt: off.json().receipt })).statusCode).toBe(200);
  });

  it("lets an old app take a consent back in v3: the read it needs, the write and the confirm", async () => {
    const { id, me } = await enabledPair();
    const path = `/v3/friendships/${id}/call-consent`;
    const writer = randomUUID();
    const read = await old("GET", path, me, undefined, { "consent-writer": writer });
    expect(read.statusCode).toBe(200);
    const { offer, high } = read.json();
    const off = await old("PUT", path, me, { friendshipId: id, enabled: false, writer, op: randomUUID(),
      writeSeq: high + 1, base: offer.ownVersion, era: offer.era });
    expect([off.statusCode, await consentOf(id, me)]).toEqual([200, 0]);
    expect((await old("POST", `${path}/confirm`, me, { receipt: off.json().offer.receipt })).statusCode).toBe(200);
  });

  // F-T-051-61: what protects is no use without the reads that lead to it. Every id below comes from a reply.
  it("lets an old app, started anew, read its way to a block, a report, a decline and every switch", async () => {
    const [me, friend, suitor, asker] = await setup.users(4);
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
    await suite.pool.query("UPDATE accounts SET profile_set = true, languages = '{en}', email_confirmed_at = now() WHERE id = ANY($1)",
      [[me!.accountId, friend!.accountId, asker!.accountId]]);
    await setup.callEnabled(me!, friend!);
    const make = (url: string, who: User, body: object) => setup.send(plain, "POST", url, who, body);
    expect((await make("/v1/friend-requests", suitor!, { to: me!.accountId, introPromptId: "new_here" })).statusCode).toBe(201);
    expect((await make("/v1/talk-requests", asker!, { kind: "practice", language: "en", promptId: "practice_short",
      to: me!.accountId, idempotencyKey: randomUUID() })).statusCode).toBe(201);

    const later = buildApp({ ...suite, config: { ...suite.config, CONSENT_V3_ENABLED: true, MIN_CLIENT_VERSION: LOWEST } });
    try {
      const base = `http://127.0.0.1:${await startServer(later, 0)}`;
      const http = async (method: string, url: string, body?: object, signedIn = true) => {
        const reply = await fetch(base + url, { method, body: body ? JSON.stringify(body) : null, headers: {
          "client-version": "2.10.2", "consent-writer": randomUUID(), ...(body && { "content-type": "application/json" }),
          ...(signedIn && { authorization: `Bearer ${me!.sessionToken}` }) } });
        return { status: reply.status, body: await reply.text() };
      };
      const read = async (url: string) => {
        const reply = await http("GET", url);
        expect([url, reply.status]).toEqual([url, 200]);
        return JSON.parse(reply.body);
      };
      const done = async (method: string, url: string, body: object, status = 200) =>
        expect([url, (await http(method, url, body)).status]).toEqual([url, status]);

      // It asks whether it is still too old, and reads the whole answer.
      expect(await http("GET", "/v1/catalog", undefined, false)).toEqual({ status: 403, body: '{"error":"client_too_old"}' });
      for (const url of ["/v1/me/profile", "/v1/me/call-settings", "/v1/me/practice"]) await read(url);
      const [friendship] = (await read("/v1/friendships")).items;
      const [message] = (await read(`/v1/friendships/${friendship.id}/messages`)).items
        .filter((item: { from: string }) => item.from === friendship.friend);
      for (const version of ["v1", "v2", "v3"]) await read(`/${version}/friendships/${friendship.id}/call-consent`);
      await read(`/v1/profiles/${friendship.friend}`);
      const [friendRequest] = (await read("/v1/friend-requests")).items
        .filter((item: { status: string }) => item.status === "pending");
      const [listed] = (await read("/v1/talk-requests")).items;
      await read(`/v1/talk-requests/${listed.id}`);

      await done("POST", `/v1/friend-requests/${friendRequest.id}/actions`, { requestId: friendRequest.id, action: "decline" });
      await done("POST", `/v1/talk-requests/${listed.id}/actions`, { requestId: listed.id, action: "decline" });
      await done("PUT", `/v1/friendships/${friendship.id}/call-consent`, { friendshipId: friendship.id, enabled: false });
      await done("PUT", "/v1/me/call-settings", { receiveCalls: false, quietHours: null });
      await done("PUT", "/v1/me/practice", { requestsOn: false });
      await done("POST", "/v1/reports", { targetAccountId: friendship.friend, context: "chat", category: "harassment",
        messageId: message.id }, 204);
      await done("POST", "/v1/blocks", { accountId: friendship.friend }, 204);
      expect((await read("/v1/friendships")).items).toEqual([]);
      expect((await suite.pool.query("SELECT 1 FROM reports WHERE reporter = $1 AND message_id = $2",
        [me!.accountId, message.id])).rowCount).toBe(1);
    } finally {
      await later.close();
    }
  });
});
