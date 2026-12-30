// Opus review of T-052 small-gaps: orders of the busy mark that the slice's test does not drive, on the real `watched`, and
// what is true of the two suspended people through the 29 days.
import { EventEmitter } from "node:events";
import { Pool } from "../../projects/yaarian/node_modules/pg/esm/index.mjs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";
import { database, H } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-model.js";
import { world } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-world.js";

const OVERLAP = "a second query on a connection while the first still runs";
const turn = () => new Promise((resolve) => setImmediate(resolve));

describe("the busy mark", () => {
  let suite: any;
  let model: any;
  beforeAll(async () => { suite = await isolatedDatabase(); model = await database(suite.pool); }, 40_000);
  afterAll(async () => { await suite?.close(); });

  const standIn = () => {
    const ends: { ok: () => void; fail: () => void }[] = [];
    const real = { connection: new EventEmitter(), getTransactionStatus: () => "T", release: () => {},
      query: () => new Promise((ok, no) => ends.push({ ok: () => ok({}), fail: () => no(new Error("query failed")) })) };
    return { ends, pool: { connect: async () => real } as any };
  };

  it("an alarm that fails gives its count back, and the first call stays counted", async () => {
    const { ends, pool } = standIn();
    let alarms = 0;
    const client = await model.watched(pool, async (blind?: string) => { if (blind) { alarms++; throw new Error("alarm failed"); } })
      .connect();
    const first = client.query("x");
    await expect(client.query("x")).rejects.toThrow("alarm failed");
    expect(ends).toHaveLength(1);
    await expect(client.query("x")).rejects.toThrow("alarm failed");   // the first still runs
    expect(alarms).toBe(2);
    ends[0]!.ok();
    await first;
    const lone = client.query("x");
    await turn();
    expect(alarms, "a lone call after failed alarms").toBe(2);
    ends[1]!.ok();
    await lone;
  });

  it("a query that fails gives its count back", async () => {
    const { ends, pool } = standIn();
    const words: string[] = [];
    const client = await model.watched(pool, async (blind?: string) => { if (blind) words.push(blind); }).connect();
    const bad = client.query("x");
    ends[0]!.fail();
    await expect(bad).rejects.toThrow("query failed");
    words.length = 0;                                                     // "a query's answer is lost" is its own word
    const lone = client.query("x");
    await turn();
    expect(words).toEqual([]);
    ends[1]!.ok();
    await lone;
  });

  it("real connections: healthy chains, errors and parallel connections raise no overlap", async () => {
    const real = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
    const words: string[] = [];
    const job = model.watched(real, async (blind?: string) => { if (blind) words.push(blind); });
    try {
      const [one, two] = [await job.connect(), await job.connect()];
      await one.query("BEGIN");
      await Promise.all([one.query("SELECT pg_sleep(0.05)"), two.query("SELECT pg_sleep(0.05)")]);
      await expect(one.query("SELECT 1/0")).rejects.toThrow("division by zero");
      await one.query("ROLLBACK");
      for (let i = 0; i < 20; i++) await one.query("SELECT 1");
      one.release(); two.release();
      for (let i = 0; i < 20; i++) await job.query("SELECT 1");
      expect(words).toEqual([]);
      // used after its release, while the next holder of the same connection works
      const old = await job.connect();
      old.release();
      const next = await job.connect();
      const running = next.query("SELECT pg_sleep(0.05)");
      await Promise.all([running, old.query("SELECT 1")]);
      console.log("after release, same connection busy:", JSON.stringify(words));
      expect(words.some((word) => word.includes(OVERLAP))).toBe(true);
      next.release();
    } finally {
      await real.end();
    }
  });

  it("MEASURED: parallel queries of the pool, whose connection is handed on while the look is still owed", async () => {
    const real = new Pool({ connectionString: suite.config.DATABASE_URL, max: 1 });
    const words: string[] = [];
    const job = model.watched(real, async (blind?: string) => {
      if (blind) words.push(blind); else await new Promise((resolve) => setTimeout(resolve, 50));
    });
    try {
      await Promise.all([job.query("SELECT 1"), job.query("SELECT 2")]);
      console.log("two parallel pool queries, one connection:", JSON.stringify(words));
    } finally {
      await real.end();
    }
  });
});

describe("two suspended people of one chat", () => {
  it("stay suspended and barred, with chat, consents and profiles, through 29 days", async () => {
    const w = await world(0);
    let first: unknown;
    try {
      const [A, B, E] = w.everyone as any[];
      const ab = await w.friends(A, B);
      for (const who of [A, B, E]) expect(await w.suspended(who)).toBe("done");
      const states = async () => (await w.eyes.query(`SELECT status, barred_at IS NOT NULL AS barred, closed_at, erased_at,
        profile_erased_at FROM accounts WHERE id = ANY($1)`, [[A.accountId, B.accountId, E.accountId]])).rows;
      const ids = (await w.eyes.query("SELECT id, barred_at FROM accounts WHERE id = ANY($1)", [[A.accountId, B.accountId]])).rows;
      expect(ids).toHaveLength(2);
      const consents = async () => (await w.eyes.query("SELECT count(*)::int AS n FROM consents WHERE friendship_id = $1", [ab])).rows[0].n;
      const before = await consents();
      for (let hours = 0; hours < H.accountLate; hours += 58) {
        await w.advance(w.m.v + 58);
        for (const row of await states()) {
          expect(row).toEqual({ status: "suspended", barred: true, closed_at: null, erased_at: null, profile_erased_at: null });
        }
      }
      const { rows } = await w.eyes.query("SELECT removed_at, chat_erased_at FROM friendships WHERE id = $1", [ab]);
      expect(rows).toEqual([{ removed_at: null, chat_erased_at: null }]);
      expect(await consents()).toBe(before);
      console.log("hours", w.m.v, "commits watched", w.count.commits, "consents", before);
    } catch (error) { first = error; throw error; } finally { await w.close(first); }
  }, 90_000);
});
