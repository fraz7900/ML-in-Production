// Probes of the Opus review of T-052 S4 at fada9b4e. Real connections, own database.
import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Pool } from "pg";

import { buildApp } from "../../projects/yaarian/services/backend/src/app.js";
import { enforceEraBarrier } from "../../projects/yaarian/services/backend/src/consent/era.js";
import { findNoticePairs, runNoticeJob } from "../../projects/yaarian/services/backend/src/consent/notice.js";
import { warmEligibleFriendships } from "../../projects/yaarian/services/backend/src/consent/routes.js";
import { Delivery } from "../../projects/yaarian/services/backend/src/delivery.js";
import { RateLimiter } from "../../projects/yaarian/services/backend/src/limits.js";
import { idleMedia } from "../../projects/yaarian/services/backend/src/pair-lock-harness.js";
import { closeForPerson } from "../../projects/yaarian/services/backend/src/staff/codes.js";
import { lift, suspend } from "../../projects/yaarian/services/backend/src/staff/decide.js";
import { callPeople, type Person } from "../../projects/yaarian/services/backend/src/test-call-ends.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { consentEraseWorkSql, eraseConsentStep } from "../../projects/yaarian/services/backend/src/safety/erase/consent-step.js";

const TABLES = ["consent_ops", "consent_writers", "consent_owners", "consents", "pair_notice"];
let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
let services: any;
beforeEach(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  const config = { ...suite.config, CONSENT_V3_ENABLED: true };
  app = buildApp({ ...suite, media: idleMedia, config });
  people = callPeople(app, suite.pool);
  services = { pool: suite.pool, config, delivery: new Delivery(undefined) };
});
afterEach(async () => { try { await app.close(); } finally { await suite.close(); } });

const say = (text: string) => process.stdout.write(`PROBE ${text}\n`);
const sql = async (text: string, values: unknown[] = []) => (await suite.pool.query(text, values)).rows as any[];
const counts = async (id: string) => Promise.all(TABLES.map(async (t) =>
  (await sql(`SELECT count(*)::int AS n FROM ${t} WHERE friendship_id = $1`, [id]))[0].n as number));
const work = async (id: string) => (await sql(`SELECT ${consentEraseWorkSql("f")} AS w FROM friendships f WHERE id = $1`, [id]))[0].w as boolean;
const everything = async (id: string) => JSON.stringify(await Promise.all([...TABLES, "friendships"].map((t) =>
  sql(`SELECT t.xmin::text, row_to_json(t)::text AS row FROM ${t} t WHERE ${t === "friendships" ? "id" : "friendship_id"} = $1 ORDER BY 2`, [id]))));
const lineNow = () => sql("UPDATE erase_line SET line = clock_timestamp()");
async function fill(id: string, keys: string[], writers = 2, ops = 3) {
  for (const account of keys) {
    await sql(`INSERT INTO consent_writers (friendship_id, account_id, writer, high) SELECT $1, $2, md5($2 || g)::uuid, 5
      FROM generate_series(1, $3::int) g`, [id, account, writers]);
    await sql(`INSERT INTO consent_ops SELECT $1, $2, md5($2 || (1 + g % $3::int))::uuid, md5($2 || 'op' || g)::uuid
      FROM generate_series(1, $4::int) g`, [id, account, writers, ops]);
  }
}
async function pair(a?: Person) {
  const [x, y] = [a ?? await people.person(), await people.person()];
  const id = await people.enabled(x, y);
  return { a: x, b: y, id, keys: [x.accountId, y.accountId] };
}
const end = async (id: string, hours = 49) => {
  await sql("UPDATE friendships SET removed_at = clock_timestamp() - $2::int * interval '1 hour' WHERE id = $1", [id, hours]);
  await lineNow();
};
async function drain(id: string, pool = suite.pool, era = 1) {
  for (let n = 0; n < 1000; n++) {
    const r = await eraseConsentStep(pool, id, era);
    if (r.status !== "deleted_batch") return r.status;
  }
  throw new Error("never done");
}

it("P1 an ended friendship and a new living one of the same two people", async () => {
  const { a, b, id, keys } = await pair();
  await fill(id, keys);
  await end(id);
  // The helper takes the first friendship it finds of the two, so the new one is made here.
  const request = await people.askFriend(a, b);
  expect((await people.send("POST", `/v1/friend-requests/${request.id}/actions`, b, { requestId: request.id, action: "accept" })).statusCode).toBe(200);
  const fresh = (await sql(`UPDATE friendships SET since = clock_timestamp() - interval '25 hours'
    WHERE account_a = $1 AND account_b = $2 AND removed_at IS NULL RETURNING id`, [...keys].sort()))[0].id as string;
  for (const one of [a, b]) expect((await people.send("POST", `/v1/friendships/${fresh}/messages`, one, { friendshipId: fresh, text: "hello" })).statusCode).toBeLessThan(300);
  for (const one of [a, b]) expect((await people.send("PUT", `/v1/friendships/${fresh}/call-consent`, one, { friendshipId: fresh, enabled: true })).statusCode).toBe(200);
  expect(fresh).not.toBe(id);
  await fill(fresh, keys);
  const kept = await everything(fresh);
  // A living request on the new friendship, while the step for the old one is parked holding the pair key.
  let took = 0;
  const parked = await people.whileHeld((db) => db.query("SELECT 1 FROM consent_ops WHERE friendship_id = $1 FOR UPDATE", [id]),
    () => eraseConsentStep(suite.pool, id, 1).catch((e: Error) => e.message), async () => {
      const t = performance.now();
      const reply = await people.send("GET", `/v1/friendships/${fresh}/messages`, a);
      took = performance.now() - t;
      expect(reply.statusCode).toBe(200);
    });
  say(`P1 parked step: ${JSON.stringify(parked)}; a living chat read waited ${Math.round(took)} ms`);
  expect(await everything(fresh)).toBe(kept);
  expect(await drain(id)).toBe("erased");
  expect(await everything(fresh)).toBe(kept);
  expect(await counts(id)).toEqual([0, 0, 0, 0, 0]);
  expect(await eraseConsentStep(suite.pool, fresh, 1)).toEqual({ status: "not_due", deleted: 0 });
});

it("P2 the database's clock is set back inside a call", async () => {
  // The step's own connections see a statement_timestamp() that goes back two hours after k questions.
  const url = new URL(suite.config.DATABASE_URL);
  const schema = suite.redisPrefix;
  url.searchParams.set("options", `-c search_path=${schema},pg_catalog`);
  await sql("CREATE SEQUENCE asked");
  await sql("CREATE TABLE jump (k int)");
  await sql("INSERT INTO jump VALUES (0)");
  await sql(`CREATE FUNCTION statement_timestamp() RETURNS timestamptz LANGUAGE sql VOLATILE AS
    'SELECT pg_catalog.clock_timestamp() - CASE WHEN nextval(''asked'') > (SELECT k FROM jump) THEN interval ''2 hours'' ELSE interval ''0'' END'`);
  const clock = new Pool({ connectionString: url.href });
  try {
    for (const withOps of [true, false]) for (let k = 1; k <= 7; k++) {
      const { id, keys } = await pair();
      if (withOps) await fill(id, keys);
      await end(id, 49);
      await sql("UPDATE jump SET k = $1", [k]);
      await sql("ALTER SEQUENCE asked RESTART");
      const result = await eraseConsentStep(clock, id, 1).catch((e: Error) => e.message);
      say(`P2 ops=${withOps} clock back after question ${k}: ${JSON.stringify(result)} left=${JSON.stringify(await counts(id))} work=${await work(id)}`);
      expect(await drain(id)).toMatch(/erased|nothing_left/);
      expect(await work(id)).toBe(false);
    }
  } finally { await clock.end(); }
});

it("P3 an older server raises the era after the step", async () => {
  const { id, keys } = await pair();
  await fill(id, keys);
  await end(id);
  expect(await drain(id)).toBe("erased");
  // The statement of the base commit, without the new WHERE.
  await sql(`UPDATE friendships SET consent_confirmed_revision_a = NULL, consent_confirmed_value_a = NULL,
    consent_generation_a = consent_generation_a + 1, consent_confirmed_revision_b = NULL,
    consent_confirmed_value_b = NULL, consent_generation_b = consent_generation_b + 1`);
  const found = await work(id);
  const again = await drain(id);
  say(`P3 found again=${found} second step=${again} work=${await work(id)}`);
  expect([found, again, await work(id)]).toEqual([true, "erased", false]);
});

it("P4 the connection dies before or after any statement", async () => {
  const { id, keys } = await pair();
  await fill(id, keys);
  await end(id);
  let kills = 0, stages = 0;
  for (let finished = false; !finished;) {
    stages++;
    for (let n = 1; ; n++) {
      let killed = false, progressed = false;
      for (const when of ["before", "after"]) {
        const before = await everything(id);
        let seen = 0, last = "";
        const dying = { connect: async () => {
          const client: any = await suite.pool.connect();
          const query = client.query.bind(client);
          const { pid } = (await query("SELECT pg_backend_pid() AS pid")).rows[0];
          const die = async () => { killed = true; await sql("SELECT pg_terminate_backend($1, 2000)", [pid]); };
          client.on("error", () => undefined);
          client.query = async (config: any, values?: any) => {
            seen++;
            if (seen === n && when === "before") await die();
            const result = await query(config, values);
            if (seen === n) { last = config.text; if (when === "after") await die(); }
            return result;
          };
          const release = client.release.bind(client);
          client.release = (e?: any) => { client.query = query; release(e ?? true); };
          return client;
        } } as unknown as Pool;
        killed = false;
        const result = await eraseConsentStep(dying, id, 1).catch(() => "died");
        if (killed) kills++;
        const after = await everything(id);
        const left = await counts(id);
        if (after === before) expect(await work(id)).toBe(true);
        else {
          progressed = true;
          // Something was committed: only after COMMIT, a whole batch or the whole last group.
          expect(last === "" || /COMMIT/.test(last) || result !== "died", `${last} ${JSON.stringify(result)}`).toBe(true);
          expect([[6, 4, 2, 2, 1], [0, 4, 2, 2, 1], [0, 0, 2, 2, 1], [0, 0, 0, 0, 0]].map(String)).toContain(String(left));
          expect(await work(id)).toBe(String(left) !== "0,0,0,0,0");
          break;
        }
      }
      if (progressed || n > 60) break;
    }
    finished = !(await work(id));
    if (stages > 6) throw new Error("no end");
  }
  say(`P4 ${kills} kills over ${stages} transactions`);
  expect(stages).toBe(3);
});

it("P5 one of many: the step's time beside big tables without statistics", async () => {
  const big = await pair(), { id, keys } = await pair();
  await fill(big.id, big.keys, 3_000, 150_000);
  await fill(id, keys, 1_500, 2_000);
  await end(id);
  for (const analyzed of [false, true]) {
    if (analyzed) { await sql("ANALYZE consent_ops"); await sql("ANALYZE consent_writers"); await fill(id, keys.map((k) => k), 0, 0).catch(() => undefined); }
    const took: number[] = [];
    for (;;) {
      const t = performance.now();
      const { status } = await eraseConsentStep(suite.pool, id, 1);
      took.push(Math.round(performance.now() - t));
      if (status !== "deleted_batch" || took.length === (analyzed ? 99 : 5)) break;
    }
    say(`P5 analyzed=${analyzed} ms per step: ${took.join(",")}`);
    expect(Math.max(...took)).toBeLessThan(1_000);
  }
  expect((await counts(big.id))[0]).toBe(300_000);
});

it("P6 a raise of the era against two streams of steps without a pause", async () => {
  const pairs = [await pair(), await pair()];
  for (const { id, keys } of pairs) { await fill(id, keys, 50, 15_000); await end(id); }
  let steps = 0, longest = 0;
  const stream = async (id: string) => {
    try {
      for (;;) {
        const t = performance.now();
        const { status } = await eraseConsentStep(suite.pool, id, 1);
        longest = Math.max(longest, performance.now() - t);
        steps++;
        if (status !== "deleted_batch") return "drained before the raise";
      }
    } catch (error: any) { return `${error.status ?? ""} ${error.code ?? ""} ${error.message}`; }
  };
  const streams = pairs.map(({ id }) => stream(id));
  await expect.poll(() => steps, { interval: 1 }).toBeGreaterThan(6);
  const t = performance.now();
  const raised = await enforceEraBarrier(suite.pool, 2);
  say(`P6 raise took ${Math.round(performance.now() - t)} ms after ${steps} steps; longest step ${Math.round(longest)} ms; streams ended: ${JSON.stringify(await Promise.all(streams))}`);
  expect(raised).toEqual({ era: 2, reset: true });
  for (const { id } of pairs) { expect(await drain(id, suite.pool, 2)).toBe("erased"); expect(await work(id)).toBe(false); }
});

it("P7 nothing that runs by itself writes to an erased pair, for each way of ending, with the messages still there", async () => {
  const staff = { pool: suite.pool, delivery: new Delivery(undefined) } as any;
  const back = async (who: Person) => {
    await sql("UPDATE accounts SET closed_at = closed_at - interval '49 hours' WHERE id = $1", [who.accountId]);
    await sql(`UPDATE account_erasures SET asked_at = asked_at - interval '49 hours', due_at = due_at - interval '49 hours',
      sign_in_kept_until = sign_in_kept_until - interval '49 hours' WHERE account_id = $1`, [who.accountId]);
  };
  const ways: Record<string, (p: Awaited<ReturnType<typeof pair>>) => Promise<unknown>> = {
    block: async ({ a, b, id }) => { await people.block(a, b); await end(id); },
    unfriend: async ({ id }) => end(id),
    deletion: async ({ b }) => { expect((await people.send("DELETE", "/v1/account", b)).statusCode).toBe(200); await back(b); },
    staff_close: async ({ b }) => { expect((await closeForPerson({ ...services, ...staff }, "s1", b.accountId)).answer).toBe("done"); await back(b); },
    new_account_same_phone: async ({ b }) => { expect((await (await people.closing(b))()).statusCode).toBe(201); await back(b); },
    deleted_while_suspended: async ({ b }) => {
      expect((await suspend(staff, "s1", b.accountId, { reason: "rules", until: new Date(Date.now() + 9e7) })).answer).toBe("done");
      expect((await people.send("DELETE", "/v1/account", b)).statusCode).toBe(200);
      await back(b);
    },
  };
  for (const [way, act] of Object.entries(ways)) {
    const made = await pair();
    await fill(made.id, made.keys);
    await act(made);
    await lineNow();
    const done = await drain(made.id);
    const rest = await everything(made.id);
    const messages = (await sql("SELECT count(*)::int AS n FROM messages WHERE friendship_id = $1", [made.id]))[0].n;
    const run = async () => {
      await warmEligibleFriendships(services);
      expect(await findNoticePairs(suite.pool)).not.toContain(made.id);
      await runNoticeJob(services, made.id);
      app.notice?.enqueue(made.id);
      await app.notice?.drain();
    };
    await run();
    const codes: string[] = [];
    for (const v of ["v1", "v2"]) {
      codes.push(`${(await people.send("GET", `/${v}/friendships/${made.id}/call-consent`, made.a)).statusCode}`);
      for (const enabled of [true, false]) codes.push(`${(await people.send("PUT", `/${v}/friendships/${made.id}/call-consent`, made.a,
        { friendshipId: made.id, enabled })).statusCode}`);
    }
    codes.push(`${(await people.send("POST", `/v1/friendships/${made.id}/messages`, made.a, { friendshipId: made.id, text: "x" })).statusCode}`);
    let lifted = "";
    if (way === "deleted_while_suspended") { lifted = JSON.stringify(await lift(staff, "s1", made.b.accountId).catch((e: Error) => e.message)); await run(); }
    say(`P7 ${way}: ${done}, messages left ${messages}, routes ${codes.join(" ")} ${lifted}`);
    expect(await everything(made.id), way).toBe(rest);
    expect(await work(made.id), way).toBe(false);
    expect(new Set(codes), way).toEqual(new Set(["404"]));
    // A later block by the one who stayed.
    expect((await people.block(made.a, made.b)).statusCode).toBe(204);
    expect([await counts(made.id), await work(made.id)], way).toEqual([[0, 0, 0, 0, 0], false]);
  }
});

it("P9 old and new consent writes under way when the pair ends", async () => {
  const kinds = ["v1 on", "v1 off", "v2 on", "v2 off", "v2 confirm", "v3 off", "v3 confirm"];
  const results = await Promise.all(kinds.map(async (kind) => {
    const [version, what] = kind.split(" ") as [string, string];
    const { a, id, keys } = await pair();
    await fill(id, keys);
    if (what === "on") await people.send("PUT", `/v1/friendships/${id}/call-consent`, a, { friendshipId: id, enabled: false });
    const headers = { authorization: `Bearer ${a.sessionToken}`, "consent-writer": randomUUID() };
    const url = `/${version}/friendships/${id}/call-consent`;
    let payload: object = { friendshipId: id, enabled: what === "on" };
    if (version === "v3") payload = { friendshipId: id, enabled: false, writer: randomUUID(), op: randomUUID(), writeSeq: 1, base: 0, era: 1 };
    if (what === "confirm") {
      const offer = (await app.inject({ method: "GET", url, headers })).json();
      payload = { receipt: version === "v3" ? offer.offer.receipt : offer.receipt };
    }
    const send = () => app.inject({ method: what === "confirm" ? "POST" : "PUT", url: what === "confirm" ? `${url}/confirm` : url, headers, payload });
    // Held: the row this request stops at. The holder itself ends the pair, so the end commits while the request waits.
    const client = await suite.pool.connect();
    let step: Promise<unknown> | undefined, reply: any;
    try {
      await client.query("BEGIN");
      const row = version === "v3" ? "consent_owners WHERE friendship_id = $1 FOR UPDATE"
        : what === "confirm" ? "friendships WHERE id = $1 FOR UPDATE" : what === "on" ? "pair_notice WHERE friendship_id = $1 FOR UPDATE"
          : "friendships WHERE id = $1 FOR UPDATE";
      await client.query(`SELECT 1 FROM ${row}`, [id]);
      await client.query("UPDATE friendships SET removed_at = clock_timestamp() - interval '49 hours' WHERE id = $1", [id]);
      const pid = (await client.query("SELECT pg_backend_pid() AS pid")).rows[0].pid;
      const running = send();
      void running.then(() => undefined);
      let waited = false;
      for (let i = 0; i < 300 && !waited; i++) {
        waited = (await sql("SELECT 1 FROM pg_stat_activity WHERE $1 = ANY(pg_blocking_pids(pid))", [pid])).length > 0;
        if (!waited) await new Promise((r) => setTimeout(r, 5));
      }
      expect(waited, `${kind} was reached`).toBe(true);
      await client.query("COMMIT");
      await lineNow();
      step = eraseConsentStep(suite.pool, id, 1).then((r) => r.status, (e: Error) => e.message);
      reply = await running;
    } finally { await client.query("ROLLBACK"); client.release(); }
    const first = await step;
    const last = await drain(id);
    return { kind, status: reply.statusCode, first, last, left: await counts(id), work: await work(id), later: (await send()).statusCode };
  }));
  for (const r of results) {
    say(`P9 ${JSON.stringify(r)}`);
    expect([r.left, r.work, r.later], r.kind).toEqual([[0, 0, 0, 0, 0], false, 404]);
  }
});
