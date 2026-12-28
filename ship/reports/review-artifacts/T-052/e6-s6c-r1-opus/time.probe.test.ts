// Fresh Opus, T-052 S6c, question 1 and the orchestrator's points 3 and 4: how long one call of eraseCallStep lasts for each
// order of ends, with real locks too; what is left after "Query read timeout"; how far a pair of heavy calls comes.
import { createServer, connect, type AddressInfo, type Socket } from "node:net";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { PoolClient } from "pg";

import { buildApp, createAppPool } from "@src/app.js";
import { RateLimiter } from "@src/limits.js";
import { idleMedia } from "@src/pair-lock-harness.js";
import { eraseCallStep } from "@src/safety/erase/call-step.js";
import { callPeople } from "@src/test-call-ends.js";
import { isolatedDatabase } from "@src/test-db.js";

let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
let app: ReturnType<typeof buildApp>;
let people: ReturnType<typeof callPeople>;
beforeAll(async () => {
  vi.spyOn(RateLimiter.prototype, "check").mockResolvedValue();
  suite = await isolatedDatabase();
  app = buildApp({ ...suite, media: idleMedia, config: { ...suite.config, FRIEND_CALLS_ENABLED: true } });
  people = callPeople(app, suite.pool);
});
afterAll(async () => { try { await app?.close(); } finally { await suite?.close(); } });
const sql = (text: string, values: unknown[] = []) => suite.pool.query(text, values);

async function pairOf(calls: number) {
  const [caller, callee] = [await people.person(), await people.person()];
  const id = await people.enabled(caller, callee);
  const { rows } = await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at, accepted_at)
    SELECT 'call_' || md5($1 || i), $1, $2, $3, 'ended', now(), now() + interval '1 minute', now() FROM generate_series(1, $4::int) i RETURNING id`,
  [id, caller.accountId, callee.accountId, calls]);
  await sql("UPDATE friendships SET removed_at = now() - interval '49 hours' WHERE id = $1", [id]);
  await sql("UPDATE erase_line SET line = now() - interval '48 hours'");
  return { id, calls: (await sql("SELECT id FROM calls WHERE id = ANY($1) ORDER BY id", [rows.map((row) => row.id)])).rows.map((row) => row.id as string) };
}
const left = async (id: string) => (await sql("SELECT 1 FROM calls WHERE friendship_id = $1", [id])).rowCount;
async function run(id: string, pool = suite.pool) {
  const began = performance.now();
  const answer = await eraseCallStep(pool, id).then(({ status, deleted }) => `${status} ${deleted}`,
    (error: { code?: string; message: string }) => `THROWN ${error.code ?? "no code"} "${error.message}"`);
  return { ms: Math.round(performance.now() - began), answer };
}

// What each attempt meets at its first DELETE: L = a lock failure after 0.9 s, T = more than its time, E = a lock failure at once.
const ORDERS = ["L", "LL", "T", "TT", "TLL", "LTL", "LTT", "TLT", "LT"];
it("orders", async () => {
  await sql(`CREATE TABLE s6co_plan (n int PRIMARY KEY, what text); CREATE SEQUENCE s6co_n;
    CREATE FUNCTION s6co_meet() RETURNS trigger LANGUAGE plpgsql AS $$ DECLARE w text; k int := nextval('s6co_n'); BEGIN
      SELECT what INTO w FROM s6co_plan WHERE n = k;
      IF w = 'L' THEN PERFORM pg_sleep(0.9); RAISE SQLSTATE '55P03'; ELSIF w = 'T' THEN PERFORM pg_sleep(9); END IF; RETURN NULL; END $$;
    CREATE TRIGGER s6co_meet BEFORE DELETE ON call_participants FOR EACH STATEMENT EXECUTE FUNCTION s6co_meet()`);
  try {
    for (const order of ORDERS) {
      const p = await pairOf(2);
      await sql("DELETE FROM s6co_plan");
      await sql("ALTER SEQUENCE s6co_n RESTART");
      await sql("INSERT INTO s6co_plan SELECT n, w FROM unnest($1::text[]) WITH ORDINALITY t(w, n)", [[...order]]);
      const got = await run(p.id);
      const tries = (await sql("SELECT last_value, is_called FROM s6co_n")).rows[0];
      console.log(`NOTE order ${order.padEnd(4)} ${String(got.ms).padStart(5)} ms, ${tries.last_value} attempts, ${got.answer}, calls left ${await left(p.id)}`);
    }
  } finally {
    await sql("DROP TRIGGER s6co_meet ON call_participants; DROP FUNCTION s6co_meet(); DROP SEQUENCE s6co_n; DROP TABLE s6co_plan");
  }
}, 60_000);

// The same with row locks only: other connections hold the calls and let go one after another, so each wait is below 250 ms.
it("a late lock failure, then the time, then a lock failure, by row locks alone", async () => {
  const p = await pairOf(8);
  const hold = async (id: string) => {
    const db = await suite.pool.connect();
    await db.query("BEGIN");
    await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [id]);
    return db;
  };
  const drop = async (db: PoolClient) => { await db.query("ROLLBACK"); db.release(); };
  const holders = await Promise.all(p.calls.map(hold));
  const running = run(p.id);
  const at = (ms: number, act: () => Promise<unknown>) => new Promise<void>((resolve, reject) => setTimeout(() => act().then(() => resolve(), reject), ms));
  // First attempt: 1 to 3 go at 200, 400 and 600 ms, the 4th stays: 55P03 at about 850. Second: 4 to 7 go every 200 ms, so its
  // second ends in a wait. Third (one call): the 1st call is held again.
  await Promise.all([at(200, () => drop(holders[0]!)), at(400, () => drop(holders[1]!)), at(600, () => drop(holders[2]!)),
    at(1050, () => drop(holders[3]!)), at(1250, () => drop(holders[4]!)), at(1450, () => drop(holders[5]!)), at(1700, () => drop(holders[6]!))]);
  // Asked for while the second attempt has it, so it is ours the moment that attempt is undone.
  const again = hold(p.calls[0]!);
  const got = await running;
  await drop(await again);
  await drop(holders[7]!);
  console.log(`NOTE row locks alone: ${JSON.stringify(got)}, calls left ${await left(p.id)}`);
}, 30_000);

// A TCP proxy before the server: `delay` ms on each answer; `onCommit` ms more on the answer to a COMMIT.
async function through(delay: number, onCommit: number, act: (pool: typeof suite.pool, seen: { commits: number }) => Promise<void>) {
  const url = new URL(suite.config.DATABASE_URL);
  const seen = { commits: 0 }, sockets = new Set<Socket>();
  const server = createServer((client) => {
    const up = connect(Number(url.port || 5432), url.hostname);
    let extra = 0;
    for (const socket of [client, up]) { sockets.add(socket); socket.on("error", () => undefined); }
    client.on("data", (chunk) => { if (chunk.includes("COMMIT")) { seen.commits++; extra = onCommit; } up.write(chunk); });
    up.on("data", (chunk) => { const wait = delay + extra; extra = 0; setTimeout(() => client.write(chunk), wait); });
    client.on("close", () => up.destroy());
    up.on("close", () => client.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const own = new URL(url.href);
  own.hostname = "127.0.0.1";
  own.port = String((server.address() as AddressInfo).port);
  const pool = createAppPool(own.href);
  pool.on("error", () => undefined);
  try { await act(pool, seen); } finally { await pool.end(); for (const socket of sockets) socket.destroy(); server.close(); }
}
it("the time runs out in the client", async () => {
  for (const [delay, onCommit] of [[0, 0], [40, 0], [60, 0], [70, 0], [80, 0], [90, 0], [150, 0], [0, 950], [0, 1500]] as const) {
    const p = await pairOf(2);
    await through(delay, onCommit, async (pool, seen) => {
      const got = await run(p.id, pool);
      await new Promise((resolve) => setTimeout(resolve, 200));
      console.log(`NOTE answers ${delay} ms late, COMMIT's ${onCommit} ms more: ${JSON.stringify(got)}, COMMITs sent ${seen.commits}, calls left ${await left(p.id)}`);
    });
  }
}, 60_000);

it("window: a batch whose DELETE ends just inside the second leaves no time for the rest", async () => {
  await sql(`CREATE FUNCTION s6co_near() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(current_setting('s6co.ms')::float8 / 1000); RETURN NULL; END $$;
    CREATE TRIGGER s6co_near AFTER DELETE ON calls FOR EACH STATEMENT EXECUTE FUNCTION s6co_near()`);
  try {
    for (const ms of [940, 950, 960, 965, 970, 975, 980, 985, 990, 1000]) {
      const p = await pairOf(2);
      await sql(`ALTER FUNCTION s6co_near() SET s6co.ms = '${ms}'`);
      const got = await run(p.id);
      console.log(`NOTE last DELETE ${ms} ms: ${JSON.stringify(got)}, calls left ${await left(p.id)}`);
    }
  } finally {
    await sql("DROP TRIGGER s6co_near ON calls; DROP FUNCTION s6co_near()");
  }
}, 60_000);

it("a pair whose calls are heavy: how far one minute of the step comes", async () => {
  const p = await pairOf(60);
  await sql(`CREATE FUNCTION s6co_heavy() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN PERFORM pg_sleep(0.03); RETURN NULL; END $$;
    CREATE TRIGGER s6co_heavy AFTER DELETE ON calls FOR EACH ROW EXECUTE FUNCTION s6co_heavy()`);
  try {
    const took: string[] = [];
    let spent = 0;
    while (spent < 15_000) { const got = await run(p.id); spent += got.ms; took.push(`${got.ms}:${got.answer}`); }
    console.log(`NOTE heavy calls of 30 ms: ${took.length} steps in ${spent} ms, calls left of 60: ${await left(p.id)}; first ${took[0]}, last ${took.at(-1)}`);
  } finally {
    await sql("DROP TRIGGER s6co_heavy ON calls; DROP FUNCTION s6co_heavy()");
  }
  expect(await left(p.id)).toBeLessThan(60);
}, 60_000);
