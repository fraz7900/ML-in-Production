// T-029 S5b (consent/**): the legacy consent routes take the keyed classes of design section 3 and NO account row lock. Rows:
//  - V's legacy GET (v1, v2), v2 confirm and legacy PUT complete while F's first mint with a third account is parked (the mint holds
//    F's call row and no account row), and equal their idle twins (oracle 1 and 2); F's account row held FOR UPDATE by any
//    synthetic holder never delays them either (no production route holds an account FOR UPDATE since S5d-2);
//  - a held P exclusive still makes them wait (positive control: the pair key is the serialization point);
//  - the warm-up sweep takes the pair keys only;
//  - P-deadlock: the legacy GET, confirm, PUT and the sweep run with block, accept, request, chat and report on overlapping
//    pairs, released together from a held P exclusive that the sweep is parked on (only the sweep is known to have queued; the
//    retired three-account cycle is replaced by the advisory-key order tests in pair-lock-deadlock.test.ts), and no request fails;
//  - the replay guard of confirm: two confirms with one receipt in flight together yield one 200 and one 409 (the account lock that
//    serialized them on main is gone; the friendship row lock and, behind it, the UPDATE's generation condition replace it).
import { randomUUID } from "node:crypto";

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { warmEligibleFriendships } from "./consent/routes.js";
import { Delivery } from "./delivery.js";
import { PairLockScenario, tableLock, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

type Reply = { statusCode: number; json: () => unknown };
type Statements = Array<string | [string, unknown[]]>;
const GENERATED = new Set(["id", "friendshipId", "from", "sentAt", "receipt", "expiresAt"]);
function normalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(normalize);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, GENERATED.has(key) ? "<generated>" : normalize(inner)]));
}
const shape = (reply: Reply) => ({ status: reply.statusCode, body: normalize(reply.json()) });

describe.skipIf(skipDbTests)("T-029 S5b legacy consent routes (requires compose; YAARIAN_DB_TESTS=0 skips)", { timeout: 60_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);
  beforeEach(() => { s = new PairLockScenario(suite); });
  afterEach(async () => { await s.finish(); });

  const path = (version: "v1" | "v2", id: string) => `/${version}/friendships/${id}/call-consent`;
  const accountRowUpdate = (user: User): Statements => [["SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [user.accountId]]];
  const pairExclusive = (a: User, b: User): Statements =>
    [["SELECT pg_advisory_xact_lock(min(lock_seq), max(lock_seq)) FROM accounts WHERE id = ANY($1)", [[a.accountId, b.accountId]]]];

  // V and F are friends (V ON, F OFF), F and G are call-enabled friends with a live accepted call between them.
  async function world() {
    const [v, f, g] = await s.users(3);
    const vf = await s.callEnabled(v!, f!, [v!]);
    const fg = await s.callEnabled(f!, g!);
    const created = await s.send(s.role("setup"), "POST", "/v1/calls", f, { friendshipId: fg });
    expect(created.statusCode).toBe(201);
    const call = created.json<{ id: string }>().id;
    const accepted = await s.send(s.role("setup"), "POST", `/v1/calls/${call}/actions`, g, { callId: call, action: "accept" });
    expect(accepted.statusCode).toBe(200);
    return { v: v!, f: f!, g: g!, vf, fg, call };
  }
  type World = Awaited<ReturnType<typeof world>>;
  const offer = async (w: World) => (await s.send(s.role("setup"), "GET", path("v2", w.vf), w.v)).json<{ receipt: string }>().receipt;

  // F's first mint, parked at the participant INSERT after its keys and the call row (no account row lock since S5c).
  async function parkMint(w: World) {
    const [holder, mint] = [s.role("holder"), s.role("mint")];
    await s.hold(holder, ["LOCK TABLE call_participants IN SHARE MODE"]);
    await s.park(mint, () => s.send(mint, "POST", `/v1/calls/${w.call}/token`, w.f), holder);
    return mint;
  }

  const requests = {
    "GET v1": async (w: World, role: Role) => () => s.send(role, "GET", path("v1", w.vf), w.v),
    "GET v2": async (w: World, role: Role) => () => s.send(role, "GET", path("v2", w.vf), w.v),
    "confirm v2": async (w: World, role: Role) => {
      const receipt = await offer(w);
      return () => s.send(role, "POST", `/v2/friendships/${w.vf}/call-consent/confirm`, w.v, { receipt });
    },
    "PUT ON v1": async (w: World, role: Role) => () => s.send(role, "PUT", path("v1", w.vf), w.v, { friendshipId: w.vf, enabled: true }),
    "PUT OFF v1": async (w: World, role: Role) => () => s.send(role, "PUT", path("v1", w.vf), w.v, { friendshipId: w.vf, enabled: false }),
  } as const;

  describe.each(Object.keys(requests) as Array<keyof typeof requests>)("%s", (kind) => {
    it("completes while F's first mint with G is parked, equal to its idle twin", async () => {
      const [idle, parked] = [await world(), await world()];
      const twin = shape(await (await requests[kind](idle, s.role("idleViewer")))());
      const viewer = s.role("viewer");
      const send = await requests[kind](parked, viewer); // the receipt of a confirm is fetched before anything is parked
      const mint = await parkMint(parked);
      const verdict = await s.observe(viewer, mint, send);
      expect(verdict).toMatchObject({ kind: "completed", friendBlocked: 1 });
      if (verdict.kind === "completed") expect(shape(await verdict.response)).toEqual(twin);
    });

    it("completes while F's account row is held FOR UPDATE (a transitional holder), equal to its idle twin", async () => {
      const [idle, parked] = [await world(), await world()];
      const twin = shape(await (await requests[kind](idle, s.role("idleViewer")))());
      const [holder, viewer] = [s.role("holder"), s.role("viewer")];
      const send = await requests[kind](parked, viewer);
      await s.hold(holder, accountRowUpdate(parked.f));
      const verdict = await s.observe(viewer, holder, send);
      expect(verdict.kind).toBe("completed");
      if (verdict.kind === "completed") expect(shape(await verdict.response)).toEqual(twin);
    });

    it("positive control: P(V, F) held exclusively makes V wait", async () => {
      const w = await world();
      const [holder, viewer] = [s.role("holder"), s.role("viewer")];
      const send = await requests[kind](w, viewer);
      await s.hold(holder, pairExclusive(w.v, w.f));
      const verdict = await s.observe(viewer, holder, send, undefined, 1_500);
      expect(verdict).toEqual({ kind: "coupled", blockedBy: "holder" });
    });
  });

  it("the warm-up sweep takes the pair keys only: it persists the edge while F's account row is held FOR UPDATE", async () => {
    const [v, f] = await s.users(2);
    const id = await s.befriend(v!, f!);
    for (const sender of [v!, f!]) {
      for (let n = 0; n < 5; n++) {
        await suite.pool.query("INSERT INTO messages VALUES ($1,$2,$3,$4,now())", [`msg_${randomUUID()}`, id, sender.accountId, "hi"]);
      }
    }
    const warmed = async () => (await suite.pool.query<{ w: boolean }>("SELECT warmed_up_at IS NOT NULL AS w FROM friendships WHERE id = $1", [id])).rows[0]!.w;
    expect(await warmed()).toBe(false);
    const [holder, sweeper] = [s.role("holder"), s.role("sweeper")];
    await s.hold(holder, accountRowUpdate(f!));
    const services = { pool: sweeper.pool, config: suite.config, delivery: new Delivery(undefined) } as unknown as Services;
    const verdict = await s.observe(sweeper, holder, () => warmEligibleFriendships(services), warmed);
    expect(verdict.kind).toBe("completed");
  });

  it("the sweep waits for a held P exclusive (positive control)", async () => {
    const [v, f] = await s.users(2);
    const id = await s.befriend(v!, f!);
    for (const sender of [v!, f!]) {
      for (let n = 0; n < 5; n++) {
        await suite.pool.query("INSERT INTO messages VALUES ($1,$2,$3,$4,now())", [`msg_${randomUUID()}`, id, sender.accountId, "hi"]);
      }
    }
    const [holder, sweeper] = [s.role("holder"), s.role("sweeper")];
    await s.hold(holder, pairExclusive(v!, f!));
    const services = { pool: sweeper.pool, config: suite.config, delivery: new Delivery(undefined) } as unknown as Services;
    const verdict = await s.observe(sweeper, holder, () => warmEligibleFriendships(services), undefined, 1_500);
    expect(verdict).toEqual({ kind: "coupled", blockedBy: "holder" });
  });

  // P-deadlock (design section 5): the legacy consent routes (GET, confirm, PUT ON and OFF, the sweep) beside block, accept, request
  // create, chat and report on overlapping pairs, with the account-id order rotated, never deadlock (a 40P01 or a lock timeout
  // surfaces as a 5xx). Every request runs on its own pool, so all of them are in flight together.
  it("[P-deadlock] legacy consent GET, confirm, PUT and the sweep with block, accept, request, chat and report on overlapping pairs: no 5xx in any id order", async () => {
    for (const rotation of [0, 1, 2]) {
      const users = await s.users(3);
      const [a, b, c] = [0, 1, 2].map((k) => users[(k + rotation) % 3]!);
      const ab = await s.callEnabled(a!, b!);
      const sent = await s.send(s.role("setup"), "POST", "/v1/friend-requests", c, { to: b!.accountId, introPromptId: "new_here" });
      const requestId = sent.json<{ id: string }>().id;
      const receipt = (await s.send(s.role("setup"), "GET", path("v2", ab), a)).json<{ receipt: string }>().receipt;
      // The sweep needs an eligible friendship, the very pair the mix fights over (F-T-029-2464): an edge not saved yet (the setup
      // GET saved it). It is parked at the pair key P first, so it is known to have reached it, and released into the mix.
      await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [ab]);
      const [gate, sweeper] = [s.role("gate"), s.role("p9")];
      const held = await s.hold(gate, pairExclusive(a!, b!));
      const services = { pool: sweeper.pool, config: suite.config, delivery: new Delivery(undefined) } as unknown as Services;
      const sweep = await s.park(sweeper, () => warmEligibleFriendships(services).then(() => ({ statusCode: 200 })), gate);
      const run = (name: string, request: (role: Role) => Promise<{ statusCode: number }>) => request(s.role(name));
      const mixed = Promise.all([
        run("p1", (r) => s.send(r, "GET", path("v1", ab), a)),
        run("p2", (r) => s.send(r, "GET", path("v2", ab), b)),
        run("p3", (r) => s.send(r, "POST", `/v2/friendships/${ab}/call-consent/confirm`, a, { receipt })),
        run("p4", (r) => s.send(r, "PUT", path("v1", ab), b, { friendshipId: ab, enabled: false })),
        run("p5", (r) => s.send(r, "POST", "/v1/blocks", b, { accountId: a!.accountId })),
        run("p6", (r) => s.send(r, "POST", `/v1/friend-requests/${requestId}/actions`, b, { requestId, action: "accept" })),
        run("p7", (r) => s.send(r, "POST", "/v1/friend-requests", a, { to: c!.accountId, introPromptId: "new_here" })),
        run("p8", (r) => s.chat(ab, a!, r)),
        run("p10", (r) => s.send(r, "POST", "/v1/reports", c, { targetAccountId: b!.accountId, context: "profile", category: "other" })),
        sweep.promise,
      ]);
      await held.release();
      const responses = await mixed;
      expect(responses.map((response) => response.statusCode).filter((status) => status >= 500)).toEqual([]);
    }
  });

  // The replay guard. The first confirm holds the friendship row and waits for a table lock held by the test before its write; the
  // second waits for that row, reads the new generation under it and answers 409. The UPDATE's own generation condition is a second
  // guard behind the row lock (F-T-029-2441 fix), so this goes red only when both are removed.
  it("two confirms with one receipt in flight together: one 200 and one 409", async () => {
    const w = await world();
    const receipt = await offer(w);
    const [holder, first, second] = [s.role("holder"), s.role("first"), s.role("second")];
    const held = await s.hold(holder, [tableLock("friendships")]);
    const confirm = (role: Role) => () => s.send(role, "POST", `/v2/friendships/${w.vf}/call-consent/confirm`, w.v, { receipt });
    const one = await s.park(first, confirm(first));
    const two = await s.park(second, confirm(second));
    await held.release();
    const replies = await Promise.all([one.promise, two.promise]);
    expect(replies.map((reply) => reply.statusCode).sort()).toEqual([200, 409]);
    const generation = (await suite.pool.query<{ g: string }>(
      "SELECT (CASE WHEN account_a = $2 THEN consent_generation_a ELSE consent_generation_b END)::text AS g FROM friendships WHERE id = $1",
      [w.vf, w.v.accountId])).rows[0]!.g;
    expect(generation).toBe("1");
  });
});
