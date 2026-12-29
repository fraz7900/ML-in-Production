// Opus, round 2 of T-052 S7. The author's own world and model, unchanged; `it`, `expect`, `describe` are vitest globals.
// Stories for states that the three S7 files do not reach (R1 to R4), and what the watcher sees (W).
import { Pool } from "pg";
import { database } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-model.js";
import { world } from "../../projects/yaarian/services/backend/src/safety/erase/test-s7-world.js";
import { isolatedDatabase } from "../../projects/yaarian/services/backend/src/test-db.js";

type World = Awaited<ReturnType<typeof world>>;
async function story(what: (w: World) => Promise<void>) {
  const w = await world(0);
  try { await what(w); } finally { await w.close(); }
}
const one = async (w: World, sql: string, id: string) => (await w.eyes.query(sql, [id])).rows[0];
const DONE = "SELECT closed_at IS NOT NULL AS closed, profile_erased_at IS NOT NULL AS profile, erased_at IS NOT NULL AS done, used FROM accounts WHERE id = $1";

describe("S7 round 2 gaps", () => {
  // §5: due at the EARLIER of asked_at and closed_at. Deleted while suspended, lifted (and so closed) five days later.
  it("R1 lifted five days after the deletion: the day counts from the deletion", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    await w.friends(A, B);
    expect(await w.suspended(A)).toBe("done");
    await w.remove(A);
    await w.advance(w.m.v + 30);
    await w.advance(w.m.v + 90);
    expect((await one(w, DONE, A.accountId)).closed).toBe(false);
    expect(await w.lifted(A)).toBe("done");
    expect((await one(w, DONE, A.accountId)).closed).toBe(true);
    await w.runOut();
    expect(await one(w, DONE, A.accountId)).toMatchObject({ profile: true, done: true });
  }), 60_000);

  // §2: the EARLIEST of the times. A block, and 40 hours later the other one deletes.
  it("R2 a deletion 40 hours after the block does not put the chat off", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    const ab = await w.friends(A, B);
    await w.block(A, B);
    const end = w.m.v;
    await w.advance(end + 40);
    await w.remove(B);
    await w.advance(end + 48.5);
    await w.advance(end + 72.5);
    expect(await one(w, "SELECT count(*)::int AS n FROM messages WHERE friendship_id = $1", ab)).toEqual({ n: 0 });
  }), 60_000);

  // 433: after the end a confirm is 404, with a receipt that is really good at that moment (they live for 60 s).
  it.each(["v2", "v3"])("R3 a fresh receipt of version %s confirms nothing after the end", (version) => story(async (w) => {
    const [A, B] = w.everyone as any[];
    const ab = await w.friends(A, B);
    const got = await w.send("GET", `/${version}/friendships/${ab}/call-consent`, A, undefined,
      version === "v3" ? { "consent-writer": "00000000-0000-4000-8000-000000000001" } : {});
    const receipt = version === "v3" ? (got.json() as any).offer.receipt : (got.json() as any).receipt;
    await w.block(B, A);
    await w.quiet();
    const text = (s: any) => JSON.stringify([...s].map(([t, rows]: any) => [t, [...rows].sort()]));
    const before = text(await w.db.snap());
    const reply = await w.send("POST", `/${version}/friendships/${ab}/call-consent/confirm`, A, { receipt });
    await w.quiet();
    expect(text(await w.db.snap())).toBe(before);
    expect(reply.statusCode).toBe(404);
  }), 60_000);

  // The README's "Used": a closed account that only declined reached nobody.
  it("R4 a closed account that only declined keeps the mark no", () => story(async (w) => {
    const [A, B] = w.everyone as any[];
    await w.request(A, B, "decline");
    await w.remove(B);
    await w.runOut();
    expect(await one(w, DONE, B.accountId)).toMatchObject({ used: "no", done: true });
  }), 60_000);

  // The watcher: how many looks at the rows, and whether it says that it is blind.
  it("W what the watcher sees", async () => {
    const suite = await isolatedDatabase();
    const eyes = new Pool({ connectionString: suite.config.DATABASE_URL, max: 2 });
    try {
      const db = await database(eyes);
      await eyes.query("CREATE TABLE flips (n int)");
      await eyes.query("INSERT INTO flips VALUES (0)");
      const found: Record<string, string> = {};
      const trial = async (name: string, of: Pool, run: (client: any, pool: Pool) => Promise<unknown>) => {
        const saw: string[] = [];
        const pool = db.watched(of, async (blind) => { saw.push(blind ? "BLIND" : String((await eyes.query("SELECT n FROM flips")).rows[0].n)); });
        const client = await pool.connect() as any;
        try { await run(client, pool); } catch (error) { saw.push(`threw ${(error as Error).message.slice(0, 40)}`); } finally { client.release(); }
        await eyes.query("UPDATE flips SET n = 0");
        found[name] = saw.join(",");
      };
      const two = (begin: string, commit: string) => async (c: any) => {
        for (const n of [7, 0]) { await c.query(begin); await c.query(`UPDATE flips SET n = ${n}`); await c.query(commit); }
      };
      await trial("plain", suite.pool, two("BEGIN", "COMMIT"));
      await trial("start-end", suite.pool, two("START TRANSACTION", "END"));
      await trial("begin-end", suite.pool, two("BEGIN", "END"));
      await trial("comment before commit", suite.pool, two("BEGIN", "/* done */ COMMIT"));
      await trial("savepoint", suite.pool, async (c) => {
        await c.query("BEGIN"); await c.query("SAVEPOINT s"); await c.query("UPDATE flips SET n = 3");
        await c.query("ROLLBACK TO SAVEPOINT s"); await c.query("UPDATE flips SET n = 7"); await c.query("COMMIT");
      });
      await trial("do with commits", suite.pool, (c) =>
        c.query("DO $$ BEGIN UPDATE flips SET n = 7; COMMIT; UPDATE flips SET n = 0; COMMIT; END $$"));
      await trial("batch", suite.pool, (c) => c.query("UPDATE flips SET n = 7; UPDATE flips SET n = 0"));
      await trial("trailing semicolon", suite.pool, (c) => c.query("SELECT 1;  "));
      await trial("semicolon in a text", suite.pool, (c) => c.query("SELECT 'a; b' AS x -- c; d"));
      await trial("pool query", suite.pool, (_c, p) => p.query("UPDATE flips SET n = 7"));
      // The commit goes through and its answer is lost.
      const losing = Object.create(suite.pool, { connect: { value: async () => {
        const c = await suite.pool.connect();
        return Object.create(c, { release: { value: () => c.release() }, query: { value: async (text: string) => {
          const r = await c.query(text);
          if (text === "COMMIT") throw new Error("Connection terminated unexpectedly");
          return r;
        } } });
      } } }) as Pool;
      await trial("lost commit", losing, two("BEGIN", "COMMIT"));
      (await import("node:fs")).writeFileSync(process.env.S7R2_W!, JSON.stringify(found, null, 1));
      expect(found["plain"]).toBe("7,0");
    } finally { await eyes.end(); await suite.close(); }
  }, 60_000);
});
