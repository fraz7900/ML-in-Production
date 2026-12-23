// Replies and lockout probes. Copy to services/backend/src. The old-server part needs a copy of the base backend (4e98401d) in ../../backend-old.
import { newOpaqueId } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { buildApp as buildOldApp } from "../../backend-old/src/app.js";
import { RateLimiter as OldLimiter } from "../../backend-old/src/limits.js";
import { buildApp } from "./app.js";
import { RateLimiter } from "./limits.js";
import { PairLockScenario, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase } from "./test-db.js";

const nap = (ms: number) => new Promise((r) => setTimeout(r, ms));
let suite: Suite;
let s: PairLockScenario;
const rooms = new Map<string, { nonce: string; sid: string }>();
const media: Media = {
  probe: async (id) => rooms.get(id) ?? null,
  open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
  occupied: async () => true, close: async (id) => { rooms.delete(id); },
  rooms: async () => [], participants: async () => [], remove: async () => undefined,
};
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue(undefined);
  vi.spyOn(OldLimiter.prototype, "check").mockResolvedValue(undefined);
  suite = await isolatedDatabase();
}, 30_000);
afterAll(async () => { await suite?.close(); }, 30_000);
beforeEach(() => { rooms.clear(); s = new PairLockScenario(suite, {}, media); });
afterEach(async () => { await s.finish(); });
const ring = (role: Role, user: User, friendshipId: string) => s.send(role, "POST", "/v1/calls", user, { friendshipId });
const act = (role: Role, user: User, callId: string, action: string) => s.send(role, "POST", `/v1/calls/${callId}/actions`, user, { callId, action });
const whole = (r: { statusCode: number; body: string; headers: Record<string, unknown> }) => ({ status: r.statusCode, body: r.body, headers: { ...r.headers, date: null } });

describe("new server", () => {
  it("second read: the caller's own call ends between the INSERT and the read, so the reply is about the friend", async () => {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, ca] = [await s.callEnabled(a, b), await s.callEnabled(c, a)];
    const caller = s.role("caller");
    caller.pool.on("connect", (client) => {
      const target = client as unknown as { query: (...x: unknown[]) => unknown };
      const original = target.query.bind(target);
      target.query = (...args: unknown[]) => {
        const text = typeof args[0] === "string" ? args[0] : (args[0] as { text: string }).text;
        if (!text.startsWith("SELECT 1 FROM calls WHERE state IN")) return original(...args);
        return suite.pool.query("UPDATE calls SET state = 'cancelled' WHERE friendship_id = $1", [ca]).then(() => original(...args));
      };
    });
    const holder = await s.role("holder").pool.connect();
    await holder.query("BEGIN");
    await holder.query(`INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at)
      VALUES ($1, $2, $3, $4, clock_timestamp(), clock_timestamp() + interval '1 minute')`, [newOpaqueId("call"), ca, c.accountId, a.accountId]);
    const parked = await s.park(caller, () => ring(caller, a, ab), s.role("holder"));
    await holder.query("COMMIT");
    holder.release();
    const r = await parked.promise;
    console.log("SECOND READ: friend B is free and receives calls; caller A reads", r.statusCode, r.body);
  });

  it("whole reply for a busy friend equals receiveCalls off: first, on a retry, busy as caller or callee, ringing or accepted", async () => {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, bc] = [await s.callEnabled(a, b), await s.callEnabled(b, c)];
    const x = s.role("setup");
    const settings = (receiveCalls: boolean) => s.send(x, "PUT", "/v1/me/call-settings", b, { receiveCalls, quietHours: null });
    await settings(false);
    const off = whole(await ring(x, a, ab));
    await settings(true);
    for (const [from, to] of [[b, c], [c, b]] as const) {
      const id = (await ring(x, from, bc)).json().id as string;
      expect(whole(await ring(x, a, ab))).toEqual(off);
      expect(whole(await ring(x, a, ab))).toEqual(off);
      expect((await act(x, to, id, "accept")).statusCode).toBe(200);
      expect(whole(await ring(x, a, ab))).toEqual(off);
      // Earlier refusals win over busy: with consent off the caller hears only that.
      await s.send(x, "PUT", `/v1/friendships/${ab}/call-consent`, a, { friendshipId: ab, enabled: false });
      const noConsent = await ring(x, a, ab);
      expect(noConsent.json()).toEqual({ error: "no_mutual_consent" });
      await s.send(x, "PUT", `/v1/friendships/${ab}/call-consent`, a, { friendshipId: ab, enabled: true });
      expect((await act(x, from, id, "end")).statusCode).toBe(200);
    }
    const free = await ring(x, a, ab);
    expect(free.statusCode).toBe(201);
    // Side effects of a refusal: nobody else may be able to see one.
    console.log("rows of calls after refusals", (await suite.pool.query("SELECT state FROM calls WHERE friendship_id = $1", [ab])).rows);
  });

  it("LiveKit down, 10 clean-ups due: how long a finished ring keeps both people busy", async () => {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, ac] = [await s.callEnabled(a, b), await s.callEnabled(a, c)];
    const fill = await s.users(2) as [User, User];
    const ff = await s.befriend(fill[0], fill[1]);
    // Ten calls that ended during the outage; each one queued a clean-up, as finishCall, decline, cancel and expiry all do.
    await suite.pool.query(`WITH x AS (INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
      SELECT 'call_' || md5(g::text) || md5(g::text), $1, $2, $3, 'declined', now(), now() FROM generate_series(1, 10) g RETURNING id)
      SELECT id FROM x`, [ff, fill[0].accountId, fill[1].accountId]);
    await suite.pool.query("INSERT INTO room_cleanup (call_id, retry_at) SELECT id, now() FROM calls WHERE friendship_id = $1", [ff]);
    const down: Media = { ...media, probe: async () => { await nap(2000); throw new Error("down"); }, close: async () => { await nap(2000); throw new Error("down"); } };
    const x = s.role("setup");
    const id = (await ring(x, a, ab)).json().id as string; // rings for 2 s (test setting)
    const app = buildApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media: down, maintenance: true });
    await app.ready();
    const from = Date.now();
    let view = ""; let endedForUser = 0; let freed = 0; const refused: string[] = [];
    while (!freed && Date.now() - from < 45_000) {
      view = (await s.send(x, "GET", `/v1/calls/${id}`, a)).json().state;
      if (view === "expired" && !endedForUser) endedForUser = Date.now();
      if (endedForUser) {
        const r = await ring(x, a, ac);
        if (r.statusCode === 201) freed = Date.now(); else refused.push(`${r.statusCode} ${r.body}`);
      }
      await nap(200);
    }
    console.log("LOCKOUT ms between 'expired' on GET and the next allowed ring:", freed - endedForUser, "refusals:", refused.length, [...new Set(refused)]);
    await app.close();
  }, 70_000);
});

describe("old server (base 4e98401d) on a database with 027", () => {
  let old: ReturnType<typeof buildOldApp>;
  const send = (method: "POST" | "GET", url: string, user: User, payload?: object) => old.inject({ method, url, ...(payload ? { payload } : {}),
    headers: { authorization: `Bearer ${user.sessionToken}` } });
  it("starts with maintenance, obeys the limit, says conflict, frees people on every end, and a circle has no deadlock", async () => {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, bc, ca] = [await s.callEnabled(a, b), await s.callEnabled(b, c), await s.callEnabled(c, a)];
    old = buildOldApp({ config: suite.config, pool: suite.pool, redisPrefix: suite.redisPrefix, media, maintenance: true } as never);
    await old.ready();
    const oldRing = (u: User, f: string) => send("POST", "/v1/calls", u, { friendshipId: f });
    const oldAct = (u: User, id: string, action: string) => send("POST", `/v1/calls/${id}/actions`, u, { callId: id, action });
    let id = (await oldRing(b, bc)).json().id as string;
    const busy = await oldRing(a, ab);
    console.log("OLD SERVER busy friend:", busy.statusCode, busy.body, "| own busy:", (await oldRing(b, ab)).body);
    expect(busy.statusCode).toBe(409);
    expect((await oldAct(b, id, "cancel")).statusCode).toBe(200);
    for (const how of ["decline", "end", "sweep", "block"]) {
      const made = await oldRing(b, bc);
      expect([how, made.statusCode]).toEqual([how, 201]);
      id = made.json().id;
      if (how === "decline") expect((await oldAct(c, id, "decline")).statusCode).toBe(200);
      if (how === "end") { expect((await oldAct(c, id, "accept")).statusCode).toBe(200); expect((await oldAct(b, id, "end")).statusCode).toBe(200); }
      if (how === "sweep") await expect.poll(async () => (await suite.pool.query("SELECT state FROM calls WHERE id = $1", [id])).rows[0].state, { timeout: 8000 }).toBe("expired");
      if (how === "block") break;
    }
    expect((await oldAct(b, id, "cancel")).statusCode).toBe(200);
    for (let round = 0; round < 25; round++) {
      const codes = await Promise.all([oldRing(a, ab), oldRing(b, bc), oldRing(c, ca)]);
      expect(codes.map((r) => r.statusCode).sort()).toEqual([201, 409, 409]);
      const won = codes.findIndex((r) => r.statusCode === 201);
      expect((await oldAct([a, b, c][won]!, codes[won]!.json().id, "cancel")).statusCode).toBe(200);
    }
    id = (await oldRing(b, bc)).json().id;
    expect((await send("POST", "/v1/blocks", b, { accountId: c.accountId })).statusCode).toBe(204);
    expect((await oldRing(a, ab)).statusCode).toBe(201);
    await old.close();
  }, 60_000);
});

describe("new server, circles through the real route", () => {
  it("40 released circles give one call each", async () => {
    const [a, b, c] = await s.users(3) as [User, User, User];
    const [ab, bc, ca] = [await s.callEnabled(a, b), await s.callEnabled(b, c), await s.callEnabled(c, a)];
    const seen: Record<string, number> = {};
    for (let round = 0; round < 40; round++) {
      const gate = await s.hold(s.role("gate"), [tableLock("calls")]);
      const waiting = await Promise.all([["r1", a, ab], ["r2", b, bc], ["r3", c, ca]].map(([n, u, f]) =>
        s.park(s.role(n as string), () => ring(s.role(n as string), u as User, f as string), s.role("gate"))));
      await gate.release();
      const got = await Promise.all(waiting.map((w) => w.promise));
      const key = got.map((r) => `${r.statusCode}${r.statusCode === 201 ? "" : r.json().error}`).sort().join(",");
      seen[key] = (seen[key] ?? 0) + 1;
      await suite.pool.query("UPDATE calls SET state = 'cancelled' WHERE state IN ('ringing','accepted')");
    }
    console.log("circles", seen);
    expect(Object.keys(seen).every((k) => k.startsWith("201,409") && k.split(",").length === 3)).toBe(true);
  }, 60_000);
});
