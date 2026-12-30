// T-053 (F-T-053-76, 77): every route that the server has, asked with the key of a suspended person. The routes are taken
// from the server itself, so a new one is asked too; one that does not ask for a sign-in has to be named here.
import { randomUUID } from "node:crypto";

import type { HTTPMethods } from "fastify";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { remainingMs } from "./deadline.js";
import { PairLockScenario, type Role, type User } from "../pair-lock-harness.js";
import { RateLimiter } from "../limits.js";
import { isolatedDatabase, skipDbTests } from "../test-db.js";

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

const NO_SIGN_IN = ["GET /health", "GET /healthz", "GET /readyz", "GET /v1/catalog", "POST /v1/accounts"];
const OPEN_TO_THE_BARRED = ["DELETE /v1/account", "DELETE /v1/session","GET /v1/account/status", "POST /v1/session/renew"];
const IDS: Record<string, string> = { callId: "call", accountId: "acct" };
const path = (url: string) => url.replace(/:(\w+)/g, (_, name: string) => `${IDS[name] ?? (url.includes("talk") ? "treq"
  : url.includes("friend-requests") ? "freq" : "frnd")}_${"A".repeat(22)}`);

describe.skipIf(skipDbTests)("T-053 every route and a barred person (requires compose)", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let api: Role;

  beforeAll(async () => {
    suite = await isolatedDatabase();
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true });
    api = s.role("api");
    await api.app.ready();
  });
  afterAll(async () => { await s.finish(); await suite.close(); });

  // The socket reads its key from the subprotocol, every other route from the header.
  const ask = async ({ method, url }: (typeof routes)[number], who?: User) => {
    const bare = method === "GET" || method === "DELETE" || url === "/v1/session/renew" || url.endsWith("/token");
    const reply = await s.send(api, method, path(url), who, bare ? undefined : {}, {
      "consent-writer": randomUUID(), ...(who && { "sec-websocket-protocol": `yaarian.v1, ${who.sessionToken}` }) });
    return [reply.statusCode, reply.body === "" ? "" : (reply.json() as { error?: string }).error];
  };

  it.each(["suspended", "banned"])("lets a %s person into renewal, sign-out and the own status, and nowhere else", async (status) => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    const [who, leaving] = await s.users(2);
    // Each app of the harness registers them again.
    const all = [...new Map(routes.map((route) => [`${route.method} ${route.url}`, route])).values()];
    const unsigned = await Promise.all(all.map(async (route) => ({ route, got: await ask(route) })));
    const signedIn = unsigned.filter(({ got }) => got[0] === 401).map(({ route }) => route);
    expect(unsigned.filter(({ got }) => got[0] !== 401).map(({ route }) => `${route.method} ${route.url}`).sort())
      .toEqual(NO_SIGN_IN);
    await suite.pool.query("UPDATE accounts SET status = $2 WHERE id = ANY($1)", [[who!.accountId, leaving!.accountId], status]);
    const open: string[] = [];
    // Sign-out and deletion last: each ends the key it is asked with, so the deletion has a person of its own.
    const last = [["/v1/session", who], ["/v1/account", leaving]] as const;
    // One after another: one key holds only so many places in the sign-in line (D-616).
    const answers = [];
    for (const route of signedIn.filter((one) => !last.some(([url]) => one.url === url))) {
      answers.push({ route, got: await ask(route, who) });
    }
    for (const [url, by] of last) {
      const route = signedIn.find((one) => one.url === url)!;
      answers.push({ route, got: await ask(route, by) });
    }
    for (const { route, got } of answers) {
      if (got[0] !== 403 || got[1] !== "suspended") open.push(`${route.method} ${route.url}`);
    }
    expect(open.sort()).toEqual(OPEN_TO_THE_BARRED);
    expect(signedIn.length).toBeGreaterThan(30);
  });

  it("gives the second look one second and no more (F-T-053-125)", async () => {
    const [me] = await s.users(1);
    const lookups = await import("./session-lookup.js");
    const lookup = lookups.lookupSession;
    const times: number[] = [];
    vi.spyOn(lookups, "lookupSession").mockImplementation(async (...args) => {
      if (args[2]) times.push(remainingMs(args[2]));
      const found = await lookup(...args);
      await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [me!.accountId]);
      return found;
    });
    expect((await s.send(api, "GET", "/v1/me/profile", me!)).statusCode).toBe(403);
    // The sign-in of this route has no deadline; the second look does.
    expect(times).toHaveLength(1);
    expect(times[0]).toBeGreaterThan(900);
    expect(times[0]).toBeLessThanOrEqual(1_000);
    vi.restoreAllMocks();
  });

  it("gives a v3 route the word too, though its time is spent when the second look comes", async () => {
    const [me, friend] = await s.users(2);
    const id = await s.callEnabled(me!, friend!);
    // Suspended just after the sign-in, so that the route's own check finds it and the second look follows the held time.
    const lookups = await import("./session-lookup.js");
    const lookup = lookups.lookupSession;
    vi.spyOn(lookups, "lookupSession").mockImplementationOnce(async (...args) => {
      const found = await lookup(...args);
      await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [me!.accountId]);
      return found;
    });
    const reply = await s.send(api, "GET", `/v3/friendships/${id}/call-consent`, me!, undefined, { "consent-writer": randomUUID() });
    expect([reply.statusCode, reply.json()]).toEqual([403, { error: "suspended" }]);
  });
});
