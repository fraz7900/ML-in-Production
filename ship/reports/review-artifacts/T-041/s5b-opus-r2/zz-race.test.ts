// Reviewer probe (T-041 S5b, Opus r1b). A request that is already waiting while the other person's hang-up or block commits, with
// the clean-up of the room held in LiveKit afterwards. Real connections; prints, per way to end, how the replies fell out.
import { appendFileSync } from "node:fs";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import type { Media } from "./rooms/media.js";
import { callPeople, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

const ROUNDS = Number(process.env.ROUNDS ?? "12");
const HOLD_MS = 700;
const say = (...parts: string[]) => appendFileSync(process.env.PROBE_OUT!, `${parts.join(" ")}\n`);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
type Reply = { statusCode: number; json: () => unknown };

describe("race", { timeout: 110_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let people: ReturnType<typeof callPeople>;
  const lines: string[] = [];
  const stub = roomStub();
  let gate: { reached: boolean; released: Promise<void> } | undefined;
  let openGate: { enter: () => void; released: Promise<void> } | undefined;
  const media: Media = { ...stub.media,
    open: async (...args) => {
      if (openGate) { const mine = openGate; openGate = undefined; mine.enter(); await mine.released; }
      return stub.media.open(...args);
    },
    close: async (...args) => {
      if (gate) { gate.reached = true; await gate.released; }
      await stub.media.close(...args);
    } };

  beforeAll(async () => {
    suite = await isolatedDatabase();
    const push = async () => undefined;
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool: suite.pool, redisPrefix: suite.redisPrefix,
      media, push: { standard: push, voip: push }, log: (line) => lines.push(line) });
    await app.ready();
    people = callPeople(app, suite.pool);
    await suite.pool.query("UPDATE call_kind_switches SET enabled = true WHERE kind = 'practice'");
  }, 30_000);
  afterAll(async () => { await app?.close(); await suite?.close(); }, 30_000);

  const blockedBy = async (pid: number) => (await suite.pool.query<{ pid: number }>(
    "SELECT pid FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).rows.map((row) => row.pid);
  async function until<T>(look: () => Promise<T | undefined>): Promise<T> {
    for (let turn = 0; turn < 400; turn += 1) {
      const found = await look();
      if (found !== undefined) return found;
      await sleep(5);
    }
    throw new Error("never reached");
  }

  // The end stops just before its commit, on the insert of the clean-up row; the asked request then waits behind it.
  async function round(call: TestCall, end: () => PromiseLike<Reply>, ask: () => PromiseLike<Reply>) {
    const holder = await suite.pool.connect();
    let release!: () => void;
    gate = { reached: false, released: new Promise<void>((resolve) => { release = resolve; }) };
    const mine = gate;
    try {
      await holder.query("BEGIN");
      await holder.query("LOCK TABLE room_cleanup IN SHARE MODE");
      const { pid } = (await holder.query<{ pid: number }>("SELECT pg_backend_pid() AS pid")).rows[0]!;
      const ending = Promise.resolve(end());
      const ender = await until(async () => (await blockedBy(pid))[0]);
      let done = 0;
      const asked = Promise.resolve(ask()).then((reply) => { done = performance.now(); return reply; });
      await until(async () => (await blockedBy(ender))[0]);
      const from = performance.now();
      await holder.query("COMMIT");
      await sleep(HOLD_MS);
      const waited = done === 0;
      if (waited || !mine.reached) say("   LATE", JSON.stringify({ waited, reached: mine.reached, loopMs: Math.round(performance.now() - from),
        db: (await suite.pool.query("SELECT state, wait_event_type AS type, wait_event AS event, left(query, 70) AS q, (clock_timestamp() - query_start)::text AS age FROM pg_stat_activity WHERE datname = current_database() AND state <> 'idle' AND pid <> pg_backend_pid()")).rows }));
      const reached = mine.reached;
      release();
      gate = undefined;
      const reply = await asked;
      return { waited, reached, took: Math.round(done - from), reply: `${reply.statusCode} ${JSON.stringify(reply.json())}`.slice(0, 60),
        ended: (await ending).statusCode };
    } finally {
      release();
      gate = undefined;
      await holder.query("ROLLBACK").catch(() => undefined);
      holder.release();
    }
  }
  function show(name: string, all: Array<Awaited<ReturnType<typeof round>>>) {
    const count = (values: string[]) => Object.fromEntries([...new Set(values)].sort().map((v) => [v, values.filter((x) => x === v).length]));
    const quick = all.filter((r) => !r.waited).map((r) => r.took).sort((a, b) => a - b);
    say("RACE", name, JSON.stringify({ rounds: all.length, waitedForCleanup: all.filter((r) => r.waited).length,
      barrierReached: all.filter((r) => r.reached).length, replies: count(all.map((r) => r.reply)),
      ended: count(all.map((r) => String(r.ended))), quickMedianMs: quick[Math.floor(quick.length / 2)] ?? null }));
  }

  const token = (call: TestCall) => people.send("POST", `/v1/calls/${call.id}/token`, call.callee);
  const accept = (call: TestCall) => people.action(call.callee, call.id, "accept");
  const block = (call: TestCall) => people.block(call.caller, call.callee);

  it.each([
    ["token, hang-up", "accepted", (c: TestCall) => people.action(c.caller, c.id, "end"), token],
    ["token, block", "accepted", block, token],
    ["accept, cancel", "ringing", (c: TestCall) => people.action(c.caller, c.id, "cancel"), accept],
    ["accept, block", "ringing", block, accept],
  ] as const)("in flight while the end commits: %s", async (name, kind, end, ask) => {
    const all = [];
    for (let turn = 0; turn < ROUNDS; turn += 1) {
      const call = await people.friendCall(kind);
      all.push(await round(call, () => end(call), () => ask(call)));
    }
    show(name, all);
    expect(all.every((r) => r.reached)).toBe(true);
  });

  // The token is parked in the room probe, the call ends, its clean-up is held: then the probe answers.
  it.each(["hang-up", "block"])("the token is in the probe when the call ends: %s", async (how) => {
    const seen = [];
    for (let turn = 0; turn < 4; turn += 1) {
      const call = await people.friendCall("accepted");
      const probe = stub.armProbe();
      let done = false;
      const asked = Promise.resolve(token(call)).then((reply) => { done = true; return reply; });
      await probe.entered;
      let release!: () => void;
      gate = { reached: false, released: new Promise<void>((resolve) => { release = resolve; }) };
      const mine = gate;
      const ending = Promise.resolve(how === "block" ? block(call) : people.action(call.caller, call.id, "end"));
      await until(async () => mine.reached || undefined);
      probe.release();
      await sleep(500);
      const waited = !done;
      release();
      gate = undefined;
      const reply = await asked;
      seen.push(`${waited ? "waited" : "quick"} ${reply.statusCode} ${reply.body} / ${(await ending).statusCode}`);
    }
    say("PROBE", how, JSON.stringify(seen));
  });

  // The accept has committed and waits for LiveKit to open the room; then the caller ends the call.
  it.each(["hang-up", "block"])("the accept is opening the room when the call ends: %s", async (how) => {
    const seen = [];
    for (let turn = 0; turn < 3; turn += 1) {
      const call = await people.friendCall("ringing");
      let release!: () => void;
      const released = new Promise<void>((resolve) => { release = resolve; });
      const entered = new Promise<void>((enter) => { openGate = { enter, released }; });
      const asked = Promise.resolve(accept(call));
      await entered;
      const ending = Promise.resolve(how === "block" ? block(call) : people.action(call.caller, call.id, "end"));
      await until(async () => (await suite.pool.query("SELECT 1 FROM calls WHERE id = $1 AND state = 'ended'", [call.id])).rowCount || undefined);
      release();
      const reply = await asked;
      const body = reply.json<{ error?: string; call?: { state: string }; state?: string }>();
      seen.push(`${reply.statusCode} ${body.error ?? body.state ?? body.call?.state} / ${(await ending).statusCode}`);
    }
    say("OPEN", how, JSON.stringify(seen));
  });

  // Both sides of the ring: the other person's cause must not show in how long a refused token takes. Interleaved.
  it("a token during the ring, by cause", async () => {
    const names = ["none", "consent withdrawn", "suspended"] as const;
    const times: Record<string, number[]> = Object.fromEntries(names.map((name) => [name, []]));
    const calls: Array<[string, TestCall]> = [];
    for (let pair = 0; pair < 9; pair += 1) {
      const name = names[pair % 3]!;
      const call = await people.friendCall("ringing");
      if (name === "consent withdrawn") {
        await suite.pool.query("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [call.friendshipId, call.callee.accountId]);
      }
      if (name === "suspended") await suite.pool.query("UPDATE accounts SET status = 'suspended' WHERE id = $1", [call.callee.accountId]);
      calls.push([name, call]);
    }
    for (let turn = 0; turn < 8; turn += 1) for (const [name, call] of calls) {
      const from = performance.now();
      const reply = await people.send("POST", `/v1/calls/${call.id}/token`, call.caller);
      if (turn) times[name]!.push(performance.now() - from);
      expect([reply.statusCode, reply.json()]).toEqual([403, { error: "not_accepted" }]);
    }
    const median = (all: number[]) => [...all].sort((a, b) => a - b)[Math.floor(all.length / 2)]!.toFixed(1);
    say("RINGTOKEN ms", JSON.stringify(Object.fromEntries(names.map((name) => [name, median(times[name]!)]))));
  });
});
