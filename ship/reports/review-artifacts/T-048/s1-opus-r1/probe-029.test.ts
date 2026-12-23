// Probes of migration 029 on real tables with rows; same place as F-T-048-31-upgrade-401.test.ts. R_LATER = folder with 026 to 028.
import { createHash, randomUUID } from "node:crypto";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

import { buildApp as buildOldApp } from "../../../base-backend/src/app.js";
import { migrate } from "../db.js";
import { isolatedDatabase } from "../test-db.js";

const HERE = new URL("../../migrations/", import.meta.url);
const LATER = pathToFileURL(`${process.env.R_LATER}/`);
const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const say = (label: string, value: unknown) => process.stderr.write(`PROBE ${label}: ${JSON.stringify(value)}\n`);

describe("029 on tables with rows", () => {
  let db: Awaited<ReturnType<typeof isolatedDatabase>>;
  let owner: Pool;
  let base: string;
  const opened: { pool: Pool; schema: string }[] = [];

  beforeAll(async () => {
    db = await isolatedDatabase();
    const url = new URL(db.config.DATABASE_URL);
    url.searchParams.delete("options");
    base = url.href;
    owner = new Pool({ connectionString: base });
  }, 30_000);
  afterAll(async () => {
    for (const { pool, schema } of opened) { await pool.end(); await owner.query(`DROP SCHEMA ${schema} CASCADE`); }
    await owner.end();
    await db.close();
  }, 30_000);

  async function folder(files: Record<string, URL>, change: (name: string, text: string) => string = (_name, text) => text) {
    const directory = await mkdtemp(new URL("../../../probe-", import.meta.url).pathname);
    for (const [name, from] of Object.entries(files)) {
      await writeFile(`${directory}/${name}`, change(name, await readFile(new URL(name, from), "utf8")));
    }
    return pathToFileURL(`${directory}/`);
  }
  const names = async (from: URL, keep: (name: string) => boolean) =>
    Object.fromEntries((await readdir(from)).filter(keep).map((name) => [name, from]));
  const upTo25 = () => names(HERE, (name) => name < "026");
  const later = () => names(LATER, (name) => /^02[678]/.test(name));
  const only29 = () => names(HERE, (name) => name.startsWith("029"));

  async function schemaWith() {
    const schema = `r48p_${randomUUID().replaceAll("-", "")}`;
    await owner.query(`CREATE SCHEMA ${schema}`);
    const url = new URL(base);
    url.searchParams.set("options", `-c search_path=${schema}`);
    const pool = new Pool({ connectionString: url.href });
    opened.push({ pool, schema });
    return { pool, schema, url: url.href };
  }
  const id = (name: string) => `acct_${name.padEnd(24, "x")}`;
  const people = [["active", "active"], ["banned", "banned"], ["paused", "suspended"], ["noid", "active"]] as const;
  const installs: Record<string, string | null> = { active: "abcdef01-2345-4abc-8def-abcdefabcdef".toUpperCase(),
    banned: randomUUID(), paused: randomUUID(), noid: null };

  async function fill(pool: Pool) {
    for (const [name, status] of people) {
      await pool.query(`INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult, status, interests, quiet_hours)
        VALUES ($1,$2,$3,'2026-12-16',true,$4,'{music}','{"a":1}')`, [id(name), installs[name], `h_${name}`, status]);
      await pool.query("INSERT INTO sessions VALUES ($1,$2,now() + interval '3 days')", [sha(`${name}`), id(name)]);
    }
    const [a, b] = [id("active"), id("noid")];
    await pool.query("INSERT INTO blocks VALUES ($1,$2)", [id("paused"), a]);
    await pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ('fshp_1',$1,$2,now())", [a, b]);
    await pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ('m1','fshp_1',$1,'hi',now())", [a]);
    await pool.query("INSERT INTO calls (id, friendship_id, caller, callee, created_at, ring_expires_at) VALUES ('c1','fshp_1',$1,$2,now(),now()+interval '1 minute')", [a, b]);
  }
  // Everything except the three columns of 029 and install_id.
  const rest = async (pool: Pool) => (await pool.query(`SELECT to_jsonb(a) - '{install_id,install_hash,line_id,closed_at,email_confirmed_at}'::text[] AS row
    FROM accounts a ORDER BY id`)).rows;
  const shape = async (pool: Pool, schema: string) => {
    const strip = (rows: { s: string }[]) => rows.map((row) => row.s.replaceAll(schema, "S")).sort();
    return {
      columns: strip((await pool.query(`SELECT table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable AS s
        FROM information_schema.columns WHERE table_schema = $1`, [schema])).rows),
      indexes: strip((await pool.query("SELECT indexdef AS s FROM pg_indexes WHERE schemaname = $1", [schema])).rows),
      constraints: strip((await pool.query(`SELECT conrelid::regclass || ' ' || conname || ' ' || convalidated || ' ' || pg_get_constraintdef(oid) AS s
        FROM pg_constraint WHERE connamespace = $1::regnamespace`, [schema])).rows),
      triggers: strip((await pool.query(`SELECT pg_get_triggerdef(t.oid) AS s FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
        WHERE NOT t.tgisinternal AND c.relnamespace = $1::regnamespace`, [schema])).rows),
    };
  };

  it("both orders, twice, and after a stop halfway give the same tables and lose nothing", async () => {
    const all = { ...await upTo25(), ...await later(), ...await only29() };
    const shapes = [];
    for (const order of ["026-028 first", "029 first", "stopped halfway"]) {
      const { pool, schema } = await schemaWith();
      await migrate(pool, await folder(await upTo25()));
      await fill(pool);
      const before = await rest(pool);
      if (order === "026-028 first") await migrate(pool, await folder({ ...await upTo25(), ...await later() }));
      if (order === "029 first") await migrate(pool, await folder({ ...await upTo25(), ...await only29() }));
      if (order === "stopped halfway") {
        const cut = await folder(all, (name, text) => name.startsWith("029") ? `${text}\nSELECT 1/0;` : text);
        await expect(migrate(pool, cut)).rejects.toMatchObject({ code: "22012" });
        const kept = await pool.query("SELECT id, install_id FROM accounts ORDER BY id");
        expect(kept.rows.find((row) => row.id === id("active")).install_id).toBe(installs.active!.toLowerCase());
      }
      await migrate(pool, await folder(all));
      await migrate(pool, await folder(all));
      expect(await rest(pool)).toEqual(before);
      const hashes = (await pool.query("SELECT id, install_id, install_hash FROM accounts")).rows;
      for (const [name] of people) {
        const row = hashes.find((entry) => entry.id === id(name));
        expect(row).toMatchObject({ install_id: null, install_hash: installs[name] ? sha(installs[name]!.toLowerCase()) : null });
      }
      expect((await pool.query("SELECT count(*)::int AS n FROM sessions JOIN accounts a ON a.id = account_id")).rows[0].n).toBe(4);
      // Foreign keys still work after the rewrite, both ways.
      await expect(pool.query("INSERT INTO blocks VALUES ('acct_none',$1)", [id("noid")])).rejects.toMatchObject({ code: "23503" });
      await expect(pool.query("DELETE FROM accounts WHERE id = $1", [id("active")])).rejects.toMatchObject({ code: "23503" });
      await pool.query("INSERT INTO blocks VALUES ($1,$2)", [id("noid"), id("banned")]);
      shapes.push(await shape(pool, schema));
    }
    expect(shapes[1]).toEqual(shapes[0]);
    expect(shapes[2]).toEqual(shapes[0]);
    say("indexes on accounts", shapes[0]!.indexes.filter((text) => text.includes(".accounts ")));
  }, 60_000);

  it("ways in for a plain id", async () => {
    const { pool } = await schemaWith();
    await migrate(pool);
    await pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_seed','seeded','2026-12-16',true)");
    const plain = randomUUID();
    const updated = await pool.query("UPDATE accounts SET install_id = $1 WHERE id = 'acct_seed' RETURNING install_id, install_hash", [plain]);
    say("UPDATE keeps the plain id", updated.rows[0].install_id === plain && updated.rows[0].install_hash === null);
    const client = await pool.connect();
    try {
      await client.query("BEGIN; SET LOCAL session_replication_role = replica");
      const copied = await client.query(`INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult)
        VALUES ('acct_restore',$1,'restored','2026-12-16',true) RETURNING install_id`, [randomUUID()]);
      say("INSERT with triggers off (pg_restore --disable-triggers) keeps it", copied.rows[0].install_id !== null);
      await client.query("ROLLBACK");
    } finally { client.release(); }
    // Multi-row INSERT ... SELECT, and an ON CONFLICT DO UPDATE.
    const many = await pool.query(`INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult)
      SELECT 'acct_m' || n, gen_random_uuid(), 'm_' || n, '2026-12-16', true FROM generate_series(1,3) n RETURNING install_id, length(install_hash) AS l`);
    expect(many.rows).toEqual(Array.from({ length: 3 }, () => ({ install_id: null, l: 64 })));
    // Would a CHECK (install_id IS NULL) disturb a rolled-back server? The trigger runs before it.
    await pool.query("UPDATE accounts SET install_id = NULL; ALTER TABLE accounts ADD CONSTRAINT no_plain CHECK (install_id IS NULL)");
    const old = await pool.query(`INSERT INTO accounts (id, install_id, handle, client_version, terms_version, declared_adult)
      VALUES ('acct_old',$1,'old_one','1.0.0','2026-12-16',true) ON CONFLICT DO NOTHING RETURNING id`, [randomUUID()]);
    say("old INSERT passes a CHECK (install_id IS NULL)", old.rowCount === 1);
  }, 30_000);

  it("UPDATE + ANALYZE instead of the rewrite: statistics are clean too, and an open snapshot still sees every account", async () => {
    for (const variant of ["as written", "UPDATE + ANALYZE"]) {
      const { pool, schema } = await schemaWith();
      await migrate(pool, await folder(await upTo25()));
      await fill(pool);
      await pool.query(`INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult)
        SELECT 'acct_s' || n, gen_random_uuid(), 's_' || n, '2026-12-16', true FROM generate_series(1,300) n`);
      await pool.query("ANALYZE accounts");
      const ids = (await pool.query("SELECT install_id::text AS i FROM accounts WHERE install_id IS NOT NULL")).rows.map((row) => row.i);
      const reader = await pool.connect();
      await reader.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
      await reader.query("SELECT count(*) FROM sessions"); // the snapshot; accounts is not locked yet (as pg_dump, before its LOCK TABLE)
      await migrate(pool, await folder({ ...await upTo25(), ...await only29() }, (name, text) => name.startsWith("029") && variant !== "as written"
        ? text.replace("ALTER TABLE accounts ALTER COLUMN install_id TYPE uuid USING NULL::uuid;",
          "UPDATE accounts SET install_id = NULL WHERE install_id IS NOT NULL; ANALYZE accounts;") : text));
      const seen = (await reader.query("SELECT count(*)::int AS n FROM accounts")).rows[0].n;
      await reader.query("ROLLBACK");
      reader.release();
      const held = (await pool.query(`SELECT coalesce(string_agg(concat_ws(' ', most_common_vals::text, histogram_bounds::text), ' '), '') AS t
        FROM pg_stats WHERE schemaname = $1 AND tablename = 'accounts'`, [schema])).rows[0].t as string;
      const stored = (await pool.query("SELECT accounts::text AS t FROM accounts")).rows.map((row) => row.t).join(" ");
      say(variant, { accountsInOpenSnapshot: seen, of: 304, idsInStatistics: ids.filter((value) => held.includes(value)).length,
        idsInRows: ids.filter((value) => stored.includes(value)).length });
    }
  }, 60_000);

  it("a mixed load of the old server against 029: which replies other than the usual ones?", async () => {
    const counts: Record<string, number> = {};
    for (let round = 0; round < 4; round++) {
      const { pool, url } = await schemaWith();
      await migrate(pool, await folder(await upTo25()));
      await pool.query(`INSERT INTO accounts (id, install_id, handle, terms_version, declared_adult)
        SELECT 'acct_f' || n, gen_random_uuid(), 'f_' || n, '2026-12-16', true FROM generate_series(1,2000) n`);
      const app = buildOldApp({ config: { ...db.config, DATABASE_URL: url }, redisPrefix: `${db.redisPrefix}:mix${round}`, log: () => undefined });
      await app.ready();
      const send = (method: "POST" | "GET" | "DELETE", path: string, token?: string, payload?: object) => app.inject({ method, url: path,
        ...(payload && { payload }), ...(token && { headers: { authorization: `Bearer ${token}` } }) });
      let n = 0;
      let running = true;
      const registerRenewEnd = async () => {
        while (running && n < 100) {
          const reply = await send("POST", "/v1/accounts", undefined, { installId: randomUUID(), handle: `mix_${++n}`, clientVersion: "1.0.0",
            acceptedTermsVersion: "2026-12-16", declaredAdult: true });
          const note = (what: string, code: number) => { counts[`${what} ${code}`] = (counts[`${what} ${code}`] ?? 0) + 1; };
          note("register", reply.statusCode);
          if (reply.statusCode !== 201) continue;
          const token = (reply.json() as { sessionToken: string }).sessionToken;
          note("renew", (await send("POST", "/v1/session/renew", token)).statusCode);
          note("read", (await send("GET", "/v1/friendships", token)).statusCode);
          note("sign-out", (await send("DELETE", "/v1/session", token)).statusCode);
        }
      };
      const clients = Array.from({ length: 6 }, registerRenewEnd);
      await new Promise((resolve) => setTimeout(resolve, 60));
      await migrate(pool, await folder({ ...await upTo25(), ...await only29() }));
      await new Promise((resolve) => setTimeout(resolve, 60));
      running = false;
      await Promise.all(clients);
      expect((await pool.query("SELECT count(*)::int AS n FROM accounts WHERE install_id IS NOT NULL")).rows[0].n).toBe(0);
      await app.close();
    }
    say("old server, mixed load", counts);
  }, 60_000);

  it("029 after 026 to 028 locks accounts and sessions only", async () => {
    const { pool, schema } = await schemaWith();
    await migrate(pool, await folder({ ...await upTo25(), ...await later() }));
    await fill(pool);
    const client = await pool.connect();
    await client.query("BEGIN");
    await client.query(await readFile(new URL("029_account_lines.sql", HERE), "utf8"));
    const locks = await vi.waitFor(async () => (await owner.query(`SELECT DISTINCT c.relname FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
      WHERE c.relkind = 'r' AND c.relnamespace = $1::regnamespace ORDER BY 1`, [schema])).rows.map((row) => row.relname));
    await client.query("ROLLBACK");
    client.release();
    expect(locks).toEqual(["accounts", "sessions"]);
  }, 30_000);
});
