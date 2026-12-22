// PR #164 (T-029 S5b) Opus round-2 probes of the fix pass. Copy to services/backend/src/ (pr164-opus-r2-mutants.mjs does it: ext:<file>).
//  - S: random concurrent requests of every class that touches the friendship row: no 5xx except a 503 of a v3 budget, no deadlock counted.
//  - E: the era barrier against a confirm that waits for the friendship row: confirm first, then the reset; nothing deadlocks.
//  - W: one warm event per account when confirms, GETs, a sweep and message lists race on one warm-up edge.
//  - O: V's confirm waits for the friendship row behind a holder, F blocks meanwhile: the block waits for the confirm (pair key).
//  - G: legacy PUT's facts: every other production writer waits at the pair keys while PUT is parked before its first write.
import { randomUUID } from "node:crypto";

import { CallConsentOffer } from "@yaarian/shared";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import { enforceEraBarrier } from "./consent/era.js";
import { warmEligibleFriendships } from "./consent/routes.js";
import { Delivery } from "./delivery.js";
import { PairLockScenario, type Role, type Suite, type User } from "./pair-lock-harness.js";
import type { Services } from "./services.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const path = (version: string, id: string) => `/${version}/friendships/${id}/call-consent`;

describe.skipIf(skipDbTests)("PR164 opus round-2 probes", { timeout: 120_000 }, () => {
  let suite: Suite;
  let s: PairLockScenario;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 20_000);
  afterAll(async () => { await suite?.close(); }, 20_000);
  beforeEach(() => { s = new PairLockScenario(suite, { CONSENT_V3_ENABLED: true,
    // PROBE_SLOTS=20 is the control for the 503s of S: with no wait for a per-account request slot there must be none.
    ...(process.env.PROBE_SLOTS ? { DB_VIEWER_SLOTS: Number(process.env.PROBE_SLOTS) } : {}) }); });
  afterEach(async () => { await s.finish(); vi.restoreAllMocks(); });

  const receipt = async (id: string, who: User) =>
    CallConsentOffer.parse((await s.send(s.role("setup"), "GET", path("v2", id), who)).json()).receipt;
  const confirm = (role: Role, id: string, who: User, value: string) => s.send(role, "POST", `${path("v2", id)}/confirm`, who, { receipt: value });
  const put = (role: Role, version: string, id: string, who: User, enabled: boolean) => s.send(role, "PUT", path(version, id), who, {
    friendshipId: id, enabled, ...(version === "v3" ? { writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: suite.config.CONSENT_ERA } : {}) });
  const age = async (id: string, senders: User[]) => {
    await suite.pool.query("UPDATE friendships SET since = clock_timestamp() - interval '25 hours' WHERE id = $1", [id]);
    for (const who of senders) await suite.pool.query("INSERT INTO messages VALUES ($1,$2,$3,'hi',now())", [`msg_${randomUUID()}`, id, who.accountId]);
  };
  const deadlocks = async () => Number((await suite.pool.query<{ n: string }>(
    "SELECT deadlocks::text AS n FROM pg_stat_database WHERE datname = current_database()")).rows[0]!.n);

  it.each([1, 2, 3])("S%i random mix of confirm, GET, PUT v1/v2/v3, chat, list, call, report, sweep, then a block", async () => {
    const before = await deadlocks();
    const tally = new Map<string, number>();
    const bodies: string[] = [], errors: string[] = [], hooked = new Set<Role>();
    // The database error behind a reply, and how long the request ran. 55P03 after 3 s is the v2 lock_timeout working as specified.
    const observed = (name: string) => {
      const role = s.role(name);
      if (!hooked.has(role)) {
        hooked.add(role);
        role.app.addHook("onError", async (request, reply, error) => {
          const code = (error as { code?: string }).code;
          // A 503 that is an HttpError is recorded with the frames that raised it, or its source stays unknown.
          if ((error as { status?: number }).status === 503 && !request.url.startsWith("/v3")) errors.push(`${request.method} ${request.routeOptions.url} 503 after ${Math.round(reply.elapsedTime)}ms at ${(error.stack ?? "").split("\n").slice(1, 6).map((line) => /src\/(.*?):\d+\)?$/.exec(line.trim())?.[1] ?? line.trim().slice(0, 60)).join(" < ")}`);
          if (!(error as { status?: number }).status) errors.push(`${request.method} ${request.routeOptions.url} ${code} ${error.message} ${Math.round(reply.elapsedTime)}ms`);
        });
      }
      return role;
    };
    for (let round = 0; round < 12; round++) {
      const [v, f] = await s.users(2) as [User, User];
      const id = await s.befriend(v, f);
      await age(id, [v, f]); // warm by the projection, the edge not saved: every request below races on it
      const receipts = [await receiptOf(id, v), await receiptOf(id, f)];
      const jobs: Array<Promise<unknown>> = [];
      const note = (name: string, run: Promise<{ statusCode: number; body: string }>) => jobs.push(run.then((reply) => {
        const key = `${name}:${reply.statusCode}`;
        tally.set(key, (tally.get(key) ?? 0) + 1);
        if (reply.statusCode >= 500 && !(name === "v3" && reply.statusCode === 503)) bodies.push(`${key} ${reply.body}`);
      }));
      const roles = ["one", "two", "three"].map((name) => observed(name));
      for (let i = 0; i < 24; i++) {
        const role = roles[i % 3]!, who = Math.random() < 0.5 ? v : f, on = Math.random() < 0.6;
        const kind = Math.floor(Math.random() * 9);
        if (kind === 0) note("confirm", confirm(role, id, who, receipts[who === v ? 0 : 1]!));
        else if (kind === 1) note("get1", s.send(role, "GET", path("v1", id), who));
        else if (kind === 2) note("get2", s.send(role, "GET", path("v2", id), who));
        else if (kind === 3) note("put1", put(role, "v1", id, who, on));
        else if (kind === 4) note("put2", put(role, "v2", id, who, on));
        else if (kind === 5) note("v3", put(role, "v3", id, who, on));
        else if (kind === 6) note("chat", s.chat(id, who, role));
        else if (kind === 7) note("list", s.send(role, "GET", `/v1/friendships/${id}/messages`, who));
        else note("report", s.send(role, "POST", "/v1/reports", who, { targetAccountId: (who === v ? f : v).accountId, context: "profile", category: "other" }));
      }
      if (round % 3 === 2) note("block", s.send(roles[0]!, "POST", "/v1/blocks", f, { accountId: v.accountId }));
      await Promise.all(jobs);
    }
    console.log(`PROBE S ${JSON.stringify(Object.fromEntries([...tally].sort()))} deadlocks ${await deadlocks() - before}`);
    console.log(`PROBE S errors ${JSON.stringify([...new Set(errors)].slice(0, 6))} replies ${JSON.stringify(bodies)}`);
    // The only accepted 5xx: a request that waited 2 s for one of its account's DB_VIEWER_SLOTS (admission.ts, not in this PR).
    expect(errors.filter((line) => !/ 503 after 20\d\dms at auth\/deadline\.ts:\d+ < admission\.ts/.test(line))).toEqual([]);
    expect(bodies.filter((body) => !/:503 /.test(body))).toEqual([]);
    if (process.env.PROBE_SLOTS) expect(bodies).toEqual([]);
    expect(await deadlocks() - before).toBe(0);
  });
  // A receipt without saving the edge would need a GET, and a GET saves it: reset the edge afterwards.
  async function receiptOf(id: string, who: User) {
    const value = await receipt(id, who);
    await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [id]);
    return value;
  }

  it("W one warm event per account when confirms, GETs, a sweep and lists race on one edge", async () => {
    const seen: string[] = [];
    const original = Delivery.prototype.event;
    vi.spyOn(Delivery.prototype, "event").mockImplementation(async function (this: Delivery, accounts, body, ...rest) {
      if (body.type === "consent.updated") seen.push(`${body.state.friendshipId}:${accounts[0]}`);
      return original.call(this, accounts, body, ...rest);
    });
    for (let round = 0; round < 8; round++) {
      const [v, f] = await s.users(2) as [User, User];
      const id = await s.befriend(v, f);
      const mine = [await receipt(id, v), await receipt(id, f)];
      await age(id, [v, f]);
      seen.length = 0;
      const [one, two] = [s.role("one"), s.role("two")];
      await two.app.ready();
      const services = { pool: two.pool, config: suite.config, delivery: new Delivery(undefined) } as unknown as Services;
      const replies = await Promise.all([confirm(one, id, v, mine[0]!), s.send(two, "GET", path("v2", id), v), s.send(one, "GET", path("v1", id), f),
        confirm(two, id, f, mine[1]!), s.send(two, "GET", `/v1/friendships/${id}/messages`, f), warmEligibleFriendships(services).then(() => ({ statusCode: 200 }))]);
      expect(replies.map((reply) => reply.statusCode)).toEqual([200, 200, 200, 200, 200, 200]);
      await s.until("both warm events", async () => seen.length >= 2);
      await new Promise((resolve) => setTimeout(resolve, 100));
      expect([...seen].sort()).toEqual([`${id}:${v.accountId}`, `${id}:${f.accountId}`].sort());
    }
  });

  it("O a block that starts while V's confirm waits for the friendship row waits for the confirm", async () => {
    const [v, f] = await s.users(2) as [User, User];
    const id = await s.befriend(v, f);
    const mine = await receipt(id, v);
    const [gate, viewer, blocker] = [s.role("gate"), s.role("viewer"), s.role("blocker")];
    const held = await s.hold(gate, [["SELECT 1 FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [id]]]);
    const pending = await s.park(viewer, () => confirm(viewer, id, v, mine), gate);
    const block = await s.park(blocker, () => s.send(blocker, "POST", "/v1/blocks", f, { accountId: v.accountId }), viewer);
    await held.release();
    expect((await pending.promise).statusCode).toBe(200);
    expect((await block.promise).statusCode).toBe(204);
  });

  it("G every other writer of PUT's facts waits behind a parked legacy PUT", async () => {
    const [v, f] = await s.users(2) as [User, User];
    const id = await s.callEnabled(v, f, []);
    const mine = await receipt(id, f);
    const [gate, viewer] = [s.role("gate"), s.role("viewer")];
    const held = await s.hold(gate, [["SELECT 1 FROM pair_notice WHERE friendship_id = $1 FOR UPDATE", [id]]]);
    const parked = await s.park(viewer, () => put(viewer, "v2", id, v, true), gate);
    const waited: Record<string, boolean> = {};
    const attempts: Array<[string, (role: Role) => Promise<unknown>]> = [
      ["confirm", (role) => confirm(role, id, f, mine)], ["get2", (role) => s.send(role, "GET", path("v2", id), f)],
      ["put1", (role) => put(role, "v1", id, f, true)], ["v3", (role) => put(role, "v3", id, f, true)], ["chat", (role) => s.chat(id, f, role)],
      ["list", (role) => s.send(role, "GET", `/v1/friendships/${id}/messages`, f)],
      ["block", (role) => s.send(role, "POST", "/v1/blocks", f, { accountId: v.accountId })],
      ["barrier", (role) => enforceEraBarrier(role.pool, suite.config.CONSENT_ERA + 1, { lockTimeoutMs: 700 }).catch((error: Error) => error)],
    ];
    for (const [name, run] of attempts) {
      const role = s.role(`w_${name}`);
      const handle = s.start(() => run(role));
      await s.waitBlocked(role, undefined, handle);
      waited[name] = true;
      if (name === "barrier") expect(await handle.promise).toMatchObject({ message: "consent_era_blocked" });
    }
    expect(Object.keys(waited)).toHaveLength(attempts.length);
    await held.release();
    expect((await parked.promise).statusCode).toBe(200);
  });

  // Last: it raises the stored era of this database.
  it("E the era barrier waits for a confirm parked at the friendship row, then resets", async () => {
    const [v, f] = await s.users(2) as [User, User];
    const id = await s.befriend(v, f);
    const mine = await receipt(id, v);
    const [gate, viewer, barrier] = [s.role("gate"), s.role("viewer"), s.role("barrier")];
    const held = await s.hold(gate, [["SELECT 1 FROM friendships WHERE id = $1 FOR NO KEY UPDATE", [id]]]);
    const pending = await s.park(viewer, () => confirm(viewer, id, v, mine), gate);
    const reset = await s.park(barrier, () => enforceEraBarrier(barrier.pool, suite.config.CONSENT_ERA + 1), viewer);
    await held.release();
    expect((await pending.promise).statusCode).toBe(200);
    expect(await reset.promise).toMatchObject({ reset: true });
    const { rows } = await suite.pool.query("SELECT consent_confirmed_revision_a AS revision, consent_generation_a::int AS generation FROM friendships WHERE id = $1", [id]);
    expect(rows).toEqual([{ revision: null, generation: 2 }]);
  });
});
