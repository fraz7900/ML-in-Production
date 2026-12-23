// Reviewer probe (T-041 S5b, Opus r2): several token requests parked in the room probe while a call ends and its clean-up is held.
import { appendFileSync } from "node:fs";

import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { buildApp } from "./app.js";
import type { Media } from "./rooms/media.js";
import { callPeople, type TestCall } from "./test-call-ends.js";
import { isolatedDatabase } from "./test-db.js";
import { roomStub } from "./test-room-media.js";

const say = (...parts: string[]) => appendFileSync(process.env.PROBE_OUT!, `${parts.join(" ")}\n`);
const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

describe("many", { timeout: 25_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let pool: pg.Pool;
  let people: ReturnType<typeof callPeople>;
  const stub = roomStub();
  let gate: { reached: boolean; released: Promise<void> } | undefined;
  const media: Media = { ...stub.media, close: async (...args) => {
    if (gate) { gate.reached = true; await gate.released; }
    await stub.media.close(...args);
  } };
  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = new pg.Pool({ connectionString: suite.config.DATABASE_URL, max: 6 });
    const push = async () => undefined;
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool, redisPrefix: suite.redisPrefix, media,
      push: { standard: push, voip: push }, log: (line) => { if (line.includes("token") || line.includes("internal")) say("   log", line.slice(0, 260)); } });
    await app.ready();
    people = callPeople(app, suite.pool);
  }, 30_000);
  afterAll(async () => { await app?.close(); await pool?.end(); await suite?.close(); }, 30_000);
  const token = (call: TestCall) => people.send("POST", `/v1/calls/${call.id}/token`, call.callee);

  it.each([["block", 1], ["block", 3], ["block", 5], ["hang-up", 5]] as const)("%s, %i requests", async (how, count) => {
    const call = await people.friendCall("accepted");
    if (process.env.WARM) { const held = await Promise.all(Array.from({ length: 6 }, () => pool.connect())); held.forEach((c) => c.release()); }
    say("   pool before", String(pool.totalCount), String(pool.idleCount), "node connect");
    const gates = Array.from({ length: count }, () => stub.armProbe());
    const start = performance.now(), base = stub.probes();
    const asked = gates.map((_g, n) => Promise.resolve(token(call)).then((r) => { say("  ", how, String(count), "reply", String(n), String(r.statusCode), r.statusCode === 200 ? "TOKEN" : r.body, "at", String(Math.round(performance.now() - start)), "probes", String(stub.probes() - base)); return r; }));
    for (const [n, g] of gates.entries()) {
      const entered = await Promise.race([g.entered.then(() => true), sleep(1_000).then(() => false)]);
      if (!entered) say("MANY", how, String(count), `gate ${n} never entered; pool total ${pool.totalCount} idle ${pool.idleCount} waiting ${pool.waitingCount}`);
    }
    let release!: () => void;
    gate = { reached: false, released: new Promise<void>((resolve) => { release = resolve; }) };
    const mine = gate;
    const ending = Promise.resolve(how === "block" ? people.block(call.caller, call.callee) : people.action(call.caller, call.id, "end"));
    for (let turn = 0; turn < 300 && !mine.reached; turn += 1) await sleep(10);
    const before = stub.probes();
    const from = performance.now();
    gates.forEach((g) => g.release());
    const replies = await Promise.race([Promise.all(asked), sleep(4_000).then(() => undefined)]);
    const took = Math.round(performance.now() - from);
    release();
    gate = undefined;
    say("MANY", how, String(count), JSON.stringify({ cleanupReached: mine.reached, replies: replies?.map((r) => `${r.statusCode} ${r.statusCode === 200 ? "TOKEN" : r.body}`) ?? "WAITED",
      took, probesAfter: stub.probes() - before }));
    const ended = (await ending).statusCode;
    await Promise.all(asked);
    expect([replies !== undefined, ended]).toEqual([true, how === "block" ? 204 : 200]);
  });
});
