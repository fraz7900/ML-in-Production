// Question 6: migration 044 on a filled table, statement by statement, and accounts from before it that the step then empties.
import { readFile, readdir } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { eraseProfileStep } from "@src/safety/erase/profile-step.ts";
import { testDatabaseUrl } from "@src/test-db.ts";

declare const describe: any, it: any, expect: any;
const DIR = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);
const ROWS = 200_000;

describe("044 on a filled table", () => {
  it("rewrites nothing, and says how long each part takes", async () => {
    const url = await testDatabaseUrl();
    const schema = `m44_${randomUUID().replaceAll("-", "")}`;
    const owner = new Pool({ connectionString: url.href });
    await owner.query(`CREATE SCHEMA ${schema}`);
    url.searchParams.set("options", `-c search_path=${schema}`);
    const pool = new Pool({ connectionString: url.href });
    try {
      for (const file of (await readdir(DIR)).sort().filter((f) => f < "044")) await pool.query(await readFile(new URL(file, DIR), "utf8"));
      await pool.query(`INSERT INTO accounts (id, handle, terms_version, declared_adult, interests, languages, bio, status, closed_at, line_id, call_settings_revision)
        SELECT 'acct_' || n, 'h' || n, '2026-12-16', true, '{music}', '{en}', repeat('b', 120),
          CASE n % 4 WHEN 0 THEN 'closed' WHEN 1 THEN 'suspended' ELSE 'active' END,
          CASE n % 4 WHEN 0 THEN now() - interval '673 hours' END, gen_random_uuid(), 1 + n % 5 FROM generate_series(1, $1::int) n`, [ROWS]);
      await pool.query("INSERT INTO account_erasures SELECT id, now() - interval '673 hours', now() FROM accounts WHERE status = 'suspended' AND lock_seq % 8 = 1");
      const file = async () => (await pool.query("SELECT pg_relation_filenode('accounts') AS f, pg_relation_size('accounts') AS s")).rows[0];
      const before = await file();
      const text = await readFile(new URL("044_profile_erasure.sql", DIR), "utf8");
      const [alter, index] = [text.slice(0, text.indexOf("-- Read accounts")), text.slice(text.indexOf("-- Read accounts"))];
      const client = await pool.connect();
      const times: Record<string, number> = {};
      const timed = async (name: string, work: () => Promise<unknown>) => { const t = performance.now(); await work(); times[name] = Math.round(performance.now() - t); };
      await client.query("BEGIN");
      await timed("alter", () => client.query(alter));
      const locks = (await client.query("SELECT DISTINCT mode FROM pg_locks WHERE relation = 'accounts'::regclass AND pid = pg_backend_pid()")).rows.map((r: any) => r.mode);
      // Another's plain read waits until the commit.
      const reading = (async () => { const t = performance.now(); await pool.query("SELECT 1 FROM accounts WHERE id = 'acct_4'"); times.readWaited = Math.round(performance.now() - t); })();
      await timed("index", () => client.query(index));
      await client.query("COMMIT"); client.release();
      await reading;
      const after = await file();
      process.stdout.write(`[044] ${ROWS} rows: ${JSON.stringify(times)} locks ${locks.join(",")} filenode ${before.f} -> ${after.f}\n`);
      expect(after).toEqual(before);
      for (const id of ["acct_4", "acct_8"]) expect(await eraseProfileStep(pool, id)).toBe(true);
      const barred = (await pool.query("SELECT account_id FROM account_erasures LIMIT 1")).rows[0].account_id;
      expect(await eraseProfileStep(pool, barred)).toBe(true);
      // The rest of what is due, in one statement of the same shape, against the check.
      const constraints = (await pool.query("SELECT conname, convalidated FROM pg_constraint WHERE conrelid = 'accounts'::regclass AND contype = 'c' ORDER BY 1")).rows;
      process.stdout.write(`[checks] ${JSON.stringify(constraints.map((c: any) => `${c.conname}${c.convalidated ? "" : " NOT VALID"}`))}\n`);
    } finally {
      await pool.end();
      await owner.query(`DROP SCHEMA ${schema} CASCADE`);
      await owner.end();
    }
  });
});
