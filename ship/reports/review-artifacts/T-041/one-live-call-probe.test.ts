// Orchestrator probe for docs/t041-s3-calls.md, section 2, claims marked (P). Own schema through isolatedDatabase.
import { afterAll, beforeAll, expect, it } from "vitest";
import type { PoolClient } from "pg";

import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

let db: Awaited<ReturnType<typeof isolatedDatabase>>;
let n = 0;
const INSERT = `INSERT INTO probe_calls (id, caller, callee, state) VALUES ($1, $2, $3, $4)`;
const id = () => `call_${(n += 1)}`;

beforeAll(async () => {
  db = await isolatedDatabase();
  await db.pool.query(`
    CREATE TABLE probe_calls (id text PRIMARY KEY, caller text NOT NULL, callee text NOT NULL, state text NOT NULL);
    ALTER TABLE probe_calls ADD CONSTRAINT one_live EXCLUDE USING gist (int8multirange(
        int8range(hashtextextended(caller, 0), hashtextextended(caller, 0), '[]'),
        int8range(hashtextextended(callee, 0), hashtextextended(callee, 0), '[]')) WITH &&)
      WHERE (state IN ('ringing','accepted'));`);
}, 30_000);
afterAll(async () => { await db?.close(); });

const add = (caller: string, callee: string, state = "accepted") => db.pool.query(INSERT, [id(), caller, callee, state]);
const blocked = async (client: PoolClient) => {
  const { rows: [me] } = await client.query("SELECT pg_backend_pid() pid");
  return () => expect.poll(async () => (await db.pool.query("SELECT cardinality(pg_blocking_pids($1)) > 0 AS waits", [me.pid])).rows[0].waits,
    { interval: 10, timeout: 4000 }).toBe(true);
};

it("refuses one person in two live calls, in every role mix, and ignores ended calls", async () => {
  await add("a", "b");
  for (const [x, y] of [["a", "c"], ["c", "a"], ["b", "c"], ["c", "b"], ["b", "a"], ["a", "b"]]) {
    await expect(add(x!, y!, "ringing")).rejects.toMatchObject({ code: "23P01", constraint: "one_live" });
  }
  await add("a", "c", "ended");
  await add("c", "d", "ringing");
  await expect(db.pool.query("UPDATE probe_calls SET state = 'ringing' WHERE state = 'ended'")).rejects.toMatchObject({ code: "23P01" });
  expect((await db.pool.query(`${INSERT} ON CONFLICT DO NOTHING RETURNING id`, [id(), "d", "e", "ringing"])).rowCount).toBe(0);
  await db.pool.query("UPDATE probe_calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
  await add("a", "d");
  await db.pool.query("UPDATE probe_calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
});

it.each(["COMMIT", "ROLLBACK"])("a second insert waits for the first; after %s it is right", async (end) => {
  const [one, two] = await Promise.all([db.pool.connect(), db.pool.connect()]);
  try {
    const waits = await blocked(two);
    await one.query("BEGIN");
    await one.query(INSERT, [id(), "p", "q", "ringing"]);
    const second = two.query(`${INSERT} ON CONFLICT DO NOTHING RETURNING id`, [id(), "r", "p", "ringing"]);
    await waits();
    await one.query(end);
    expect((await second).rowCount).toBe(end === "COMMIT" ? 0 : 1);
    await db.pool.query("UPDATE probe_calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
  } finally { one.release(); two.release(); }
});

it("an insert waits for a transaction that is ending the other call, then succeeds", async () => {
  await add("s", "t");
  const [one, two] = await Promise.all([db.pool.connect(), db.pool.connect()]);
  try {
    const waits = await blocked(two);
    await one.query("BEGIN");
    await one.query("UPDATE probe_calls SET state = 'ended' WHERE caller = 's' AND state = 'accepted'");
    const second = two.query(`${INSERT} ON CONFLICT DO NOTHING RETURNING id`, [id(), "t", "u", "ringing"]);
    await waits();
    await one.query("COMMIT");
    expect((await second).rowCount).toBe(1);
    await db.pool.query("UPDATE probe_calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
  } finally { one.release(); two.release(); }
});

it("a three-person ring gives one call and no deadlock, 40 times", async () => {
  const clients = await Promise.all([1, 2, 3].map(() => db.pool.connect()));
  const seen: Record<string, number> = {};
  try {
    for (let round = 0; round < 40; round += 1) {
      const pairs = [["x", "y"], ["y", "z"], ["z", "x"]] as const;
      const results = await Promise.all(clients.map(async (client, i) => {
        await client.query("BEGIN");
        try {
          const r = await client.query(`${INSERT} ON CONFLICT DO NOTHING RETURNING id`, [id(), ...pairs[i]!, "ringing"]);
          await client.query("COMMIT");
          return r.rowCount === 1 ? "made" : "busy";
        } catch (error) {
          await client.query("ROLLBACK");
          return (error as { code: string }).code;
        }
      }));
      const key = results.sort().join(",");
      seen[key] = (seen[key] ?? 0) + 1;
      await db.pool.query("UPDATE probe_calls SET state = 'ended' WHERE state IN ('ringing','accepted')");
    }
  } finally { for (const client of clients) client.release(); }
  console.log("ring outcomes", seen);
  expect(Object.keys(seen)).toEqual(["busy,busy,made"]);
}, 30_000);

it("stays fast with 5,000 live calls", async () => {
  await db.pool.query(`INSERT INTO probe_calls SELECT 'bulk_' || i, 'm' || i, 'n' || i, 'accepted' FROM generate_series(1, 5000) i`);
  await db.pool.query("ANALYZE probe_calls");
  const start = performance.now();
  for (let i = 0; i < 50; i += 1) await expect(add(`m${i + 1}`, `fresh${i}`)).rejects.toMatchObject({ code: "23P01" });
  const refused = (performance.now() - start) / 50;
  const again = performance.now();
  for (let i = 0; i < 50; i += 1) await add(`free${i}`, `other${i}`);
  console.log("ms per refused insert", refused.toFixed(2), "ms per allowed insert", ((performance.now() - again) / 50).toFixed(2));
}, 60_000);
