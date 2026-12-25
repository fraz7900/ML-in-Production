// Fresh Opus, round 1 of T-053 S1a: probes on the unchanged code at 67d8a90f. They report what happens (console.info "P…")
// and assert only what the brief promises.
import { randomUUID } from "node:crypto";
import { appendFileSync } from "node:fs";

import { Call } from "@yaarian/shared";
import type { HTTPMethods } from "fastify";
import { Client } from "pg";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

import * as sessionLookup from "@src/auth/session-lookup.js";
import { RateLimiter } from "@src/limits.js";
import { PairLockScenario, type Role, type User } from "@src/pair-lock-harness.js";
import { isolatedDatabase } from "@src/test-db.js";
import { roomStub } from "@src/test-room-media.js";

// Vitest 5 hides what a passing test prints, so the results go to a file.
const say = (...parts: unknown[]) => appendFileSync(new URL("probe-results.txt", import.meta.url), `${parts.join(" ")}\n`);
const delay = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("T-053 S1a probes", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let s: PairLockScenario;
  let api: Role;
  const routes: Array<{ method: string; url: string }> = [];
  const run = (sql: string, ...values: unknown[]) => suite.pool.query(sql, values);
  const status = (who: User, value: string) => run("UPDATE accounts SET status = $2, closed_at = NULL WHERE id = $1", who.accountId, value);
  const close = (who: User) => run(`UPDATE accounts SET status = 'closed', closed_at = clock_timestamp(),
    line_id = COALESCE(line_id, $2), install_hash = NULL, install_id = NULL WHERE id = $1`, who.accountId, randomUUID());
  const answered = async (reply: ReturnType<PairLockScenario["send"]>) => {
    const got = await reply;
    return [got.statusCode, got.body === "" ? "" : (got.json() as { error?: string }).error ?? "body"] as const;
  };

  beforeAll(async () => {
    suite = await isolatedDatabase();
    s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true }, roomStub().media);
    api = s.role("api");
    api.app.addHook("onRoute", (route) => {
      for (const method of [route.method].flat()) routes.push({ method, url: route.url });
    });
    await api.app.ready();
  });
  afterEach(() => { vi.restoreAllMocks(); });
  afterAll(async () => { await s.finish(); await suite.close(); });

  // Runs `change` once, right after the first session look-up (the sign-in).
  function afterSignIn(change: () => Promise<unknown>) {
    const lookup = sessionLookup.lookupSession;
    let looks = 0;
    vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
      const found = await lookup(...args);
      if (++looks === 1) await change();
      return found;
    });
  }

  it("P1: every route of the app, with the key of a suspended, a banned and a closed account", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    const [a, b, c, other] = await s.users(4);
    await status(a!, "suspended");
    await status(b!, "banned");
    await close(c!);
    const table = api.app.printRoutes({ commonPrefix: false });
    say("P1 routes seen by the hook", routes.length, "printRoutes lines", table.split("\n").length);
    // The hook above comes after buildApp registered most routes, so the list is written out here.
    const friendship = "frnd_AAAAAAAAAAAAAAAAAAAAAA";
    const call = "call_AAAAAAAAAAAAAAAAAAAAAA";
    const all: Array<[HTTPMethods, string, object?]> = [
      ["GET", `/v1/friendships/${friendship}/messages`], ["POST", `/v1/friendships/${friendship}/messages`, { friendshipId: friendship, text: "x" }],
      ["GET", "/v1/friend-requests"], ["POST", "/v1/friend-requests", { to: other!.accountId, introPromptId: "new_here" }],
      ["POST", "/v1/friend-requests/freq_AAAAAAAAAAAAAAAAAAAAAA/actions", { requestId: "freq_AAAAAAAAAAAAAAAAAAAAAA", action: "accept" }],
      ["GET", "/v1/friendships"], ["GET", "/v1/me/profile"], ["PUT", "/v1/me/profile", { interests: [], languages: ["en"] }],
      ["GET", `/v1/profiles/${other!.accountId}`], ["GET", "/v1/discovery"], ["POST", `/v1/calls/${call}/token`],
      ["POST", "/v1/blocks", { accountId: other!.accountId }],
      ["POST", "/v1/reports", { targetAccountId: other!.accountId, context: "profile", category: "harassment" }],
      ["GET", `/v3/friendships/${friendship}/call-consent`], ["PUT", `/v3/friendships/${friendship}/call-consent`, {}],
      ["POST", `/v3/friendships/${friendship}/call-consent/confirm`, {}],
      ["POST", "/v1/calls", { friendshipId: friendship }], ["GET", `/v1/calls/${call}`],
      ["POST", `/v1/calls/${call}/actions`, { callId: call, action: "end" }],
      ["POST", `/v2/friendships/${friendship}/call-consent/confirm`, {}],
      ["GET", "/v1/me/call-settings"], ["PUT", "/v1/me/call-settings", { receiveCalls: true, quietHours: null }],
      ["GET", `/v1/friendships/${friendship}/call-consent`], ["PUT", `/v1/friendships/${friendship}/call-consent`, {}],
      ["GET", `/v2/friendships/${friendship}/call-consent`], ["PUT", `/v2/friendships/${friendship}/call-consent`, {}],
      ["GET", "/v1/talk-requests"], ["GET", "/v1/talk-requests/talk_AAAAAAAAAAAAAAAAAAAAAA"], ["GET", "/v1/me/practice"],
      ["POST", "/v1/talk-requests", {}], ["PUT", "/v1/me/practice", { requestsOn: true }],
      ["POST", "/v1/talk-requests/talk_AAAAAAAAAAAAAAAAAAAAAA/actions", {}],
    ];
    const wrong: unknown[] = [];
    for (const [method, url, body] of all) {
      for (const [who, expected] of [[a, 403], [b, 403], [c, 401]] as const) {
        const got = await answered(s.send(api, method, url, who, body));
        if (got[0] !== expected || got[1] !== (expected === 403 ? "suspended" : "unauthorized")) wrong.push([method, url, expected, got]);
      }
    }
    say("P1 routes tried", all.length, "wrong", JSON.stringify(wrong));
    expect(wrong).toEqual([]);
    for (const line of table.split("\n")) if (/\((GET|POST|PUT|DELETE|HEAD|PATCH|OPTIONS)/.test(line)) say("P1 table", line.trim());
  });

  it("P2: the consent routes, whose answer has a time limit: suspended, closed or signed out after the sign-in", async () => {
    const results: unknown[] = [];
    for (const then of ["suspended", "closed", "signed out"] as const) {
      for (const version of ["v2", "v3"]) {
        const [me, friend] = await s.users(2);
        const id = await s.callEnabled(me!, friend!);
        afterSignIn(() => then === "suspended" ? status(me!, "suspended") : then === "closed" ? close(me!)
          : status(me!, "suspended").then(() => run("DELETE FROM sessions WHERE account_id = $1", me!.accountId)));
        const started = performance.now();
        const got = await answered(s.send(api, "GET", `/${version}/friendships/${id}/call-consent`, me!, undefined,
          version === "v3" ? { "consent-writer": randomUUID() } : {}));
        vi.restoreAllMocks();
        results.push([version, then, ...got, Math.round(performance.now() - started)]);
      }
    }
    for (const result of results) say("P2", JSON.stringify(result));
  });

  it("P3: an older consent route that waits for more than two seconds before it finds the suspension", async () => {
    const [me, friend] = await s.users(2);
    const id = await s.callEnabled(me!, friend!);
    const query = Client.prototype.query as (...args: unknown[]) => unknown;
    let waited = false;
    vi.spyOn(Client.prototype, "query").mockImplementation(function (this: Client, ...args: unknown[]) {
      const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
      // Only the connections of the role that sends the request, not the notice job of the setup.
      const ours = (this as unknown as { connectionParameters: { application_name?: string } }).connectionParameters.application_name === api.appName;
      if (waited || !ours || !/pg_advisory_xact_lock/.test(text)) return query.apply(this, args) as never;
      waited = true;
      return delay(2_200).then(() => status(me!, "suspended")).then(() => query.apply(this, args)) as never;
    } as never);
    say("P3", JSON.stringify(await answered(s.send(api, "GET", `/v2/friendships/${id}/call-consent`, me!))), "waited", waited);
  });

  it("P4: the second look waits for a locked table, and for a full pool", async () => {
    const [me] = await s.users(1);
    const holder = await suite.pool.connect();
    afterSignIn(async () => {
      await status(me!, "suspended");
      // Only after the handler has read the account: the profile read does not touch `sessions`.
      await holder.query("BEGIN; LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE");
    });
    let started = performance.now();
    const locked = await answered(s.send(api, "GET", "/v1/me/profile", me!));
    say("P4 locked table", JSON.stringify(locked), Math.round(performance.now() - started), "ms");
    await holder.query("ROLLBACK");
    holder.release();
    expect(locked[0]).toBe(503);
    vi.restoreAllMocks();
    await status(me!, "active");

    const held: Array<{ release(): void }> = [];
    const secondLook = sessionLookup.lookupSession;
    let looks = 0;
    vi.spyOn(sessionLookup, "lookupSession").mockImplementation(async (...args) => {
      if (++looks === 2) while (held.length < 10) held.push(await api.pool.connect());
      const found = await secondLook(...args);
      if (looks === 1) await status(me!, "suspended");
      return found;
    });
    started = performance.now();
    const full = await answered(s.send(api, "GET", "/v1/me/profile", me!));
    say("P4 full pool", JSON.stringify(full), Math.round(performance.now() - started), "ms (checkout limit of this test pool: 5000)");
    for (const client of held) client.release();
    expect(full[0]).toBe(503);
  });

  it("P5: suspended and lifted again and again under ordinary requests: never a 401, never a 500", async () => {
    vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
    const [me, friend] = await s.users(2);
    const id = await s.callEnabled(me!, friend!);
    let going = true;
    const flipping = (async () => {
      for (let n = 0; going; n++) { await status(me!, ["suspended", "active", "banned", "active"][n % 4]!); await delay(2); }
    })();
    const seen = new Map<string, number>();
    const asks: Array<[HTTPMethods, string, object?]> = [["GET", "/v1/me/profile"], ["GET", "/v1/me/practice"], ["GET", "/v1/me/call-settings"],
      ["GET", `/v1/friendships/${id}/messages`], ["PUT", "/v1/me/call-settings", { receiveCalls: true, quietHours: null }],
      ["POST", "/v1/session/renew"], ["GET", `/v2/friendships/${id}/call-consent`]];
    try {
      for (let round = 0; round < 60; round++) {
        await Promise.all(asks.map(async ([method, url, body]) => {
          const [code, word] = await answered(s.send(api, method, url, me!, body));
          const key = `${url.endsWith("renew") ? "renew" : "other"} ${code} ${code < 400 ? "" : word}`;
          seen.set(key, (seen.get(key) ?? 0) + 1);
        }));
      }
    } finally { going = false; await flipping; }
    say("P5", JSON.stringify([...seen]));
    expect([...seen.keys()].filter((key) => / 401 | 500 /.test(key))).toEqual([]);
  });

  it("P6: an accepted call keeps its marker over a suspension, a renewal and the end of the suspension", async () => {
    const [caller, callee] = await s.users(2);
    const friendship = await s.callEnabled(caller!, callee!);
    const { id } = Call.parse((await s.send(api, "POST", "/v1/calls", caller!, { friendshipId: friendship })).json());
    const view = () => s.send(api, "GET", `/v1/calls/${id}`, callee!, undefined, { "call-view": "2" });
    const accepted = await s.send(api, "POST", `/v1/calls/${id}/actions`, callee!, { callId: id, action: "accept" }, { "call-view": "2" });
    say("P6 accept", accepted.statusCode);
    const before = (await view()).json() as Record<string, unknown>;
    await status(callee!, "suspended");
    const during = await answered(view());
    const renewed = (await s.send(api, "POST", "/v1/session/renew", callee!)).statusCode;
    await status(callee!, "active");
    const after = (await view()).json() as Record<string, unknown>;
    say("P6", before.state, before.acceptedByThisSession, JSON.stringify(during), renewed, after.state, after.acceptedByThisSession);
    expect(during).toEqual([403, "suspended"]);
  });

  it("P7: renewal and sign-out change the session row only", async () => {
    const [me] = await s.users(1);
    await status(me!, "banned");
    const account = async () => JSON.stringify((await run("SELECT to_jsonb(accounts) AS row FROM accounts WHERE id = $1", me!.accountId)).rows[0]);
    const before = await account();
    expect((await s.send(api, "POST", "/v1/session/renew", me!)).statusCode).toBe(200);
    expect((await s.send(api, "DELETE", "/v1/session", me!)).statusCode).toBe(204);
    expect(await account()).toBe(before);
  });

  it("P8: which spellings of a new 401 the scan of the new test would find", () => {
    const CAN_ANSWER_401 = /HttpError\(401|\? 401 :|unauthorized: 401/; // copied from auth/suspended.test.ts:24
    const found = (source: string) => source.split("\n").some((line) => CAN_ANSWER_401.test(line));
    for (const source of [`throw new HttpError(401, "unauthorized");`, `throw new HttpError(\n  401, "unauthorized");`,
      `return reply.code(401).send({ error: "unauthorized" });`, `const SIGNED_OUT = 401;\nthrow new HttpError(SIGNED_OUT, "unauthorized");`,
      `throw new HttpError(code === "x" ? 409 : 401, code);`, `const STATUS = { signed_out: 401 };`]) {
      say("P8", found(source) ? "found " : "MISSED", JSON.stringify(source));
    }
  });
});
