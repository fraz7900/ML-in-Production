// Reviewer probe (T-041 S5b, Opus r2): the restart of a token request that finds no live call row.
// Counts restarts (plain reads), LiveKit probes and connections; prints reply, log codes and what is left behind.
import { randomUUID } from "node:crypto";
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
const APP = `s5b_r2_${randomUUID().slice(0, 8)}`;
const proto = pg.Client.prototype as unknown as { query: (...args: unknown[]) => unknown };
const original = proto.query;

describe("restart", { timeout: 60_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  let app: ReturnType<typeof buildApp>;
  let pool: pg.Pool;
  let people: ReturnType<typeof callPeople>;
  let statements: string[] = [];
  const lines: string[] = [];
  const stub = roomStub();
  let closeGate: { reached: () => void; released: Promise<void> } | undefined;
  const media: Media = { ...stub.media, close: async (...args) => {
    if (closeGate) { closeGate.reached(); await closeGate.released; }
    await stub.media.close(...args);
  } };
  const sql = (text: string, args: unknown[] = []) => suite.pool.query(text, args);

  beforeAll(async () => {
    suite = await isolatedDatabase();
    pool = new pg.Pool({ connectionString: suite.config.DATABASE_URL, application_name: APP, max: 6 });
    const push = async () => undefined;
    app = buildApp({ config: { ...suite.config, CALL_RING_TIMEOUT_SECONDS: 60 }, pool, redisPrefix: suite.redisPrefix, media,
      push: { standard: push, voip: push }, log: (line) => lines.push(line) });
    await app.ready();
    people = callPeople(app, suite.pool);
    proto.query = function (this: { connectionParameters?: { application_name?: string } }, ...args: unknown[]) {
      if (this.connectionParameters?.application_name === APP) {
        const first = args[0] as string | { text: string };
        statements.push((typeof first === "string" ? first : first.text).replace(/\s+/g, " ").trim());
      }
      return original.apply(this, args);
    };
  }, 30_000);
  afterAll(async () => { proto.query = original; await app?.close(); await pool?.end(); await suite?.close(); }, 30_000);

  const token = (call: TestCall) => people.send("POST", `/v1/calls/${call.id}/token`, call.callee);
  const inspect = () => {
    const snapshots = statements.filter((s) => s.startsWith("SELECT c.caller, c.callee, c.state")).length;
    const commits = statements.filter((s) => /^(COMMIT|ROLLBACK)/.test(s));
    return { snapshots, rowLocks: statements.filter((s) => /FROM calls WHERE id = \$1 AND \(NOT/.test(s)).length, commits: commits.length };
  };

  async function run(name: string, during: (call: TestCall) => PromiseLike<unknown>, second?: (call: TestCall) => PromiseLike<unknown>) {
    const call = await people.friendCall("accepted");
    const first = stub.armProbe();
    const next = second ? stub.armProbe() : undefined;
    const before = stub.probes();
    const from = lines.length;
    const asked = Promise.resolve(token(call));
    await first.entered;
    await during(call);
    statements = [];
    first.release();
    if (next) { await next.entered; await second!(call); next.release(); }
    const reply = await asked;
    const seen = inspect();
    await sleep(50);
    const logged = lines.slice(from).map((l) => JSON.parse(l) as Record<string, unknown>).filter((l) => String(l.path ?? l.url ?? "").includes("token") || l.error);
    const left = (await sql(`SELECT (SELECT count(*)::int FROM call_participants WHERE call_id = $1) AS participants,
      (SELECT latest_token_exp_at IS NOT NULL FROM calls WHERE id = $1) AS minted, (SELECT state FROM calls WHERE id = $1) AS state`, [call.id])).rows[0];
    const body = reply.json<{ error?: string; token?: string }>();
    say("RUN", name, JSON.stringify({ reply: `${reply.statusCode} ${body.token ? "TOKEN" : body.error}`, probes: stub.probes() - before, ...seen,
      log: logged.map((l) => l.error ?? "-"), left, idle: pool.idleCount === pool.totalCount, waiting: pool.waitingCount }));
    return reply.statusCode;
  }
  const rotate = (call: TestCall) => {
    const nonce = `room_${randomUUID().replaceAll("-", "").slice(0, 26)}`;
    const sid = `RM_${randomUUID()}`;
    stub.rooms.set(call.id, { nonce, sid });
    return sql("UPDATE calls SET room_nonce = $2, room_sid = $3 WHERE id = $1", [call.id, nonce, sid]);
  };
  const end = (call: TestCall) => people.action(call.caller, call.id, "end");
  const block = (call: TestCall) => people.block(call.caller, call.callee);

  it("one change", async () => {
    await run("nothing", async () => undefined);
    await run("hang-up in the probe", end);
    await run("block in the probe", block);
    await run("suspension by SQL in the probe, call lives", (c) => sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [c.caller.accountId]));
    await run("consent withdrawn in the probe, call lives", (c) => sql("DELETE FROM consents WHERE friendship_id = $1 AND account_id = $2", [c.friendshipId, c.caller.accountId]));
    await run("state expired by SQL in the probe", (c) => sql("UPDATE calls SET state = 'expired', ended_at = clock_timestamp() WHERE id = $1", [c.id]).catch((e: Error) => say("   sql", e.message)));
    await run("own sign-in ended in the probe", (c) => sql("DELETE FROM sessions WHERE account_id = $1", [c.callee.accountId]));
    await run("own account suspended and call ended in the probe", async (c) => {
      await end(c);
      await sql("UPDATE accounts SET status = 'suspended' WHERE id = $1", [c.callee.accountId]);
    });
  });
  it("two changes", async () => {
    await run("rotated, then nothing", rotate, async () => undefined);
    await run("rotated, then hang-up", rotate, end);
    await run("rotated, then block", rotate, block);
    await run("rotated twice", rotate, rotate);
  });
  it("many requests at once while the clean-up is held", async () => {
    const call = await people.friendCall("accepted");
    const gates = Array.from({ length: 5 }, () => stub.armProbe());
    const asked = gates.map(() => Promise.resolve(token(call)));
    await Promise.all(gates.map((gate) => gate.entered));
    let release!: () => void;
    let reached!: () => void;
    const arrived = new Promise<void>((resolve) => { reached = resolve; });
    closeGate = { reached: () => reached(), released: new Promise<void>((resolve) => { release = resolve; }) };
    const ending = Promise.resolve(block(call));
    await arrived;
    const before = stub.probes();
    const from = performance.now();
    gates.forEach((gate) => gate.release());
    const replies = await Promise.race([Promise.all(asked), sleep(4_000).then(() => undefined)]);
    const took = Math.round(performance.now() - from);
    release();
    closeGate = undefined;
    say("MANY", JSON.stringify({ replies: replies?.map((r) => `${r.statusCode} ${r.body}`) ?? "WAITED", took, probes: stub.probes() - before, end: ((await ending) as { statusCode: number }).statusCode }));
    await Promise.all(asked);
    expect(replies).toBeDefined();
  });
});
