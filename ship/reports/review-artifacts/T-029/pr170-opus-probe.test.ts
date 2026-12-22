// PR #170 (T-029 S5c) Opus round-1 probes. Copy to projects/yaarian/services/backend/src/ and run alone:
//   YAARIAN_DB_TESTS=1 npx vitest run src/pr170-opus-probe.test.ts
// Results are the same on main (abd40df) unless a comment says otherwise.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { PairLockScenario, idleMedia, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Media } from "./rooms/media.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

describe.skipIf(skipDbTests)("PR #170 Opus probes", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => {
    const rooms = new Map<string, { nonce: string; sid: string }>();
    const media: Media = { ...idleMedia, probe: async (id) => rooms.get(id) ?? null,
      open: async (id, nonce) => { rooms.set(id, { nonce, sid: `RM_${id}` }); return `RM_${id}`; },
      close: async (id) => { rooms.delete(id); } };
    s = new PairLockScenario(suite, {}, media);
  });
  afterEach(async () => { await s.finish(); });

  const post = (r: Role, u: User, id: string) => s.send(r, "POST", "/v1/calls", u, { friendshipId: id });
  const act = (r: Role, u: User, callId: string, action: string) => s.send(r, "POST", `/v1/calls/${callId}/actions`, u, { callId, action });
  const mint = (r: Role, u: User, callId: string) => s.send(r, "POST", `/v1/calls/${callId}/token`, u);
  const pair = async () => {
    const [f, v] = await s.users(2);
    return { f: f!, v: v!, id: await s.callEnabled(f!, v!) };
  };
  const suspend = (u: User) => suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [u.accountId]);

  // No accounts index outside handle (an expression index) and the two id keys is unique, and no plain UPDATE raises the lock to FOR UPDATE.
  it("P1 every kind of plain UPDATE of accounts leaves a foreign-key KEY SHARE grantable; DELETE does not", async () => {
    const { f } = await pair();
    const holder = s.role("holder");
    const probe = s.role("probe");
    const tryShare = async () => {
      const c = await probe.pool.connect();
      try {
        await c.query("SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE NOWAIT", [f.accountId]);
        return "granted";
      } catch (error) { return (error as { code: string }).code; } finally { c.release(); }
    };
    const got: Record<string, string> = {};
    const cases = { settings: "receive_calls = NOT receive_calls", profile: "profile_set = true", status: "status = 'suspended'",
      handle: "handle = 'zz' || left(handle, 10)", lock_seq: "lock_seq = DEFAULT" };
    for (const [name, set] of Object.entries(cases)) {
      const held = await s.hold(holder, [[`UPDATE accounts SET ${set} WHERE id = $1`, [f.accountId]]]);
      got[name] = await tryShare();
      await held.release();
    }
    console.log("P1", JSON.stringify(got));
    expect(got).toEqual({ settings: "granted", profile: "granted", status: "granted", handle: "granted", lock_seq: "55P03" });
  });

  it("P2 the whole call path completes while both account rows are held FOR NO KEY UPDATE", async () => {
    const { f, v, id } = await pair();
    await s.hold(s.role("holder"), [["SELECT 1 FROM accounts WHERE id = ANY($1) FOR NO KEY UPDATE", [[f.accountId, v.accountId]]]]);
    const r = s.role("caller");
    const made = await post(r, f, id);
    expect(made.statusCode).toBe(201);
    const callId = made.json<{ id: string }>().id;
    const codes = [await act(r, v, callId, "accept"), await mint(r, f, callId), await mint(r, v, callId), await act(r, f, callId, "end")];
    expect(codes.map((c) => c.statusCode)).toEqual([200, 200, 200, 200]);
  });

  it("P3 a suspension that commits after the decision read does not stop the grant in flight (POST and mint)", async () => {
    const one = await pair();
    const [gate, poster] = [s.role("gate"), s.role("poster")];
    const held = await s.hold(gate, [tableLock("calls")]);
    const posting = await s.park(poster, () => post(poster, one.f, one.id), gate);
    await suspend(one.v);
    await held.release();
    const posted = (await posting.promise).statusCode;
    const two = await pair();
    const callId = (await post(poster, two.f, two.id)).json<{ id: string }>().id;
    expect((await act(poster, two.v, callId, "accept")).statusCode).toBe(200);
    const held2 = await s.hold(gate, ["LOCK TABLE call_participants IN SHARE ROW EXCLUSIVE MODE"]);
    const minting = await s.park(poster, () => mint(poster, two.f, callId), gate);
    await suspend(two.v);
    await held2.release();
    const minted = (await minting.promise).statusCode;
    const later = (await mint(poster, two.f, callId)).statusCode;
    console.log("P3", posted, minted, later);
    expect([posted, minted, later]).toEqual([201, 200, 403]);
  });

  // What OQ-6 asks of the later route: the suspension takes A exclusive first, and then it waits for the grant.
  it("P4 a suspension that takes A exclusive waits for a parked mint", async () => {
    const { f, v, id } = await pair();
    const [gate, r, admin] = [s.role("gate"), s.role("caller"), s.role("admin")];
    const callId = (await post(r, f, id)).json<{ id: string }>().id;
    expect((await act(r, v, callId, "accept")).statusCode).toBe(200);
    const held = await s.hold(gate, ["LOCK TABLE call_participants IN SHARE ROW EXCLUSIVE MODE"]);
    const minting = await s.park(r, () => mint(r, f, callId), gate);
    const c = await admin.pool.connect();
    const waiting = s.start(async () => {
      try { await c.query("SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1", [v.accountId]); } finally { c.release(); }
    });
    await s.waitBlocked(admin, r, waiting);
    await held.release();
    expect((await minting.promise).statusCode).toBe(200);
    await waiting.promise;
  });

  it("P5 a mix of every account writer and every call path on overlapping pairs has no 5xx and no 40P01", async () => {
    const seen: Record<string, number> = {};
    const bad: string[] = [];
    const before = (await suite.pool.query<{ d: string }>("SELECT deadlocks AS d FROM pg_stat_database WHERE datname = current_database()")).rows[0]!.d;
    for (let round = 0; round < 6; round++) {
      const [a, b, c] = await s.users(3);
      const [ab, bc, ac] = [await s.callEnabled(a!, b!), await s.callEnabled(b!, c!), await s.callEnabled(a!, c!)];
      const setup = s.role("setup");
      const call = (await post(setup, a!, ab)).json<{ id: string }>().id;
      await act(setup, b!, call, "accept");
      const note = async (name: string, request: Promise<{ statusCode: number; body: string }>) => {
        const reply = await request;
        seen[`${name}:${reply.statusCode}`] = (seen[`${name}:${reply.statusCode}`] ?? 0) + 1;
        // A mint racing the hang-up is refused 503 by the room fence (same on main); a deadlock would be a 500.
        if (reply.statusCode >= 500 && !(name.startsWith("mint") && reply.statusCode === 503)) bad.push(`${name} ${reply.statusCode} ${reply.body}`);
      };
      const r = [s.role("r0"), s.role("r1"), s.role("r2")];
      const settings = (u: User, role: Role, on: boolean) =>
        s.send(role, "PUT", "/v1/me/call-settings", u, { receiveCalls: on, quietHours: null });
      const report = (u: User, t: User, role: Role) =>
        s.send(role, "POST", "/v1/reports", u, { targetAccountId: t.accountId, context: "profile", category: "other" });
      await Promise.all([
        note("postBC", post(r[0]!, b!, bc)), note("postCB", post(r[1]!, c!, bc)), note("postAC", post(r[2]!, a!, ac)), note("postCA", post(r[0]!, c!, ac)),
        note("mintA", mint(r[1]!, a!, call)), note("mintB", mint(r[2]!, b!, call)),
        note("setA", settings(a!, r[0]!, true)), note("setB", settings(b!, r[1]!, round % 2 === 0)), note("setC", settings(c!, r[2]!, true)),
        note("reportAB", report(a!, b!, r[0]!)), note("reportCB", report(c!, b!, r[1]!)),
        note("chat", s.chat(bc, c!, r[2]!)),
        note("endA", act(r[0]!, a!, call, "end")),
        note("block", s.send(r[1]!, "POST", "/v1/blocks", c!, { accountId: a!.accountId })),
      ]);
    }
    await suite.pool.query("SELECT pg_stat_force_next_flush()").catch(() => undefined);
    const after = (await suite.pool.query<{ d: string }>("SELECT deadlocks AS d FROM pg_stat_database WHERE datname = current_database()")).rows[0]!.d;
    console.log("P5", JSON.stringify(seen), before, after);
    expect(bad).toEqual([]);
    expect(after).toBe(before);
  });
});
