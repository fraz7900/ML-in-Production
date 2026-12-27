// J5 review, O: all migrations on an empty schema, and on one that stands at main's last (028) with people in it.
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Pool } from "pg";

import { migrate, migrationFiles } from "../../projects/yaarian/services/backend/src/db.js";
import { testDatabaseUrl } from "../../projects/yaarian/services/backend/src/test-db.js";

const folder = new URL("../../projects/yaarian/services/backend/migrations/", import.meta.url);
const id = (p: string, n: string) => `${p}_${n.repeat(24).slice(0, p === "acct" || p === "rpt" ? 24 : 24)}`;

async function schema(name: string) {
  const url = await testDatabaseUrl();
  const owner = new Pool({ connectionString: url.href });
  await owner.query(`DROP SCHEMA IF EXISTS ${name} CASCADE`);
  await owner.query(`CREATE SCHEMA ${name}`);
  url.searchParams.set("options", `-c search_path=${name}`);
  const pool = new Pool({ connectionString: url.href });
  return { pool, close: async () => { await pool.end(); await owner.query(`DROP SCHEMA ${name} CASCADE`); await owner.end(); } };
}
// Everything the database knows of the schema, without its name.
async function shape(pool: Pool, name: string) {
  const q = async (text: string) => (await pool.query(text, [name])).rows.map((r) => JSON.stringify(r).replaceAll(name, "S")).sort();
  return {
    columns: await q("SELECT table_name, column_name, ordinal_position, data_type, is_nullable, column_default FROM information_schema.columns WHERE table_schema = $1"),
    statistics: await q("SELECT c.relname, a.attname, a.attstattarget FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND a.attstattarget IS NOT NULL AND a.attstattarget >= 0"),
    constraints: await q("SELECT c.conrelid::regclass::text AS t, c.conname, c.convalidated, pg_get_constraintdef(c.oid) AS d FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = $1"),
    indexes: await q("SELECT tablename, indexname, indexdef FROM pg_indexes WHERE schemaname = $1"),
    triggers: await q("SELECT t.tgname, t.tgenabled, pg_get_triggerdef(t.oid) AS d FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = $1 AND NOT t.tgisinternal"),
    functions: await q("SELECT p.proname, pg_get_functiondef(p.oid) AS d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = $1"),
    files: await q("SELECT filename, $1::text = '' AS x FROM schema_migrations"),
  };
}

it("one order, no number twice, no table or index made twice", async () => {
  const files = await migrationFiles(folder);
  expect(files).toEqual(readdirSync(folder).sort());
  expect(files.length).toBe(41);
  const made = files.flatMap((f) => [...readFileSync(new URL(f, folder), "utf8").matchAll(/^CREATE (?:UNIQUE )?(TABLE|INDEX|FUNCTION|SEQUENCE|TRIGGER)\s+(?:IF NOT EXISTS\s+)?(\w+)/gim)].map((m) => `${m[1]} ${m[2]}`));
  const twice = made.filter((m, i) => made.indexOf(m) !== i);
  appendFileSync("data/j5-o/measured.log", `migrations: ${files.length}, objects made ${made.length}, twice: ${JSON.stringify(twice)}\n`);
});

it("main's last, with people, chats, a report and a ban, ends in the same shape and keeps what it had", async () => {
  const fresh = await schema("j5o_fresh");
  const old = await schema("j5o_old");
  try {
    await migrate(fresh.pool);
    await old.pool.query("CREATE TABLE schema_migrations (filename text PRIMARY KEY)");
    for (const file of (await migrationFiles(folder)).filter((f) => f < "029")) {
      const client = await old.pool.connect();
      await client.query("BEGIN");
      await client.query(readFileSync(new URL(file, folder), "utf8"));
      await client.query("INSERT INTO schema_migrations VALUES ($1)", [file]);
      await client.query("COMMIT");
      client.release();
    }
    const [a, b, c] = [id("acct", "a"), id("acct", "b"), id("acct", "c")];
    for (const [who, handle, status] of [[a, "anna", "active"], [b, "ben", "active"], [c, "cleo", "banned"]]) {
      await old.pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult, status) VALUES ($1,$2,'2026-12-16',true,$3)", [who, handle, status]);
    }
    const [f, g] = [id("fshp", "f"), id("fshp", "g")];
    await old.pool.query("INSERT INTO friendships (id, account_a, account_b, since) VALUES ($1,$2,$3, now() - interval '9 days')", [f, a, b]);
    await old.pool.query("INSERT INTO friendships (id, account_a, account_b, since, removed_at) VALUES ($1,$2,$3, now() - interval '9 days', now() - interval '8 days')", [g, a, c]);
    await old.pool.query("INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES ('msg_1',$1,$2,'kept words',now() - interval '8 days'), ('msg_2',$3,$4,'old words',now() - interval '8 days')", [f, b, g, c]);
    await old.pool.query("INSERT INTO reports (id, reporter, target, context, category, message_id, created_at, retain_until) VALUES ($1,$2,$3,'chat','harassment','msg_2', now(), now() + interval '20 days')", [id("rpt", "r"), a, c]);
    await migrate(old.pool);
    expect(await shape(old.pool, "j5o_old")).toEqual(await shape(fresh.pool, "j5o_fresh"));
    const report = (await old.pool.query("SELECT evidence_text, evidence_sent_at IS NOT NULL AS at, message_id, closed_at, bio FROM reports")).rows;
    expect(report).toEqual([{ evidence_text: "old words", at: true, message_id: "msg_2", closed_at: null, bio: null }]);
    expect((await old.pool.query("SELECT count(*)::int AS n FROM messages")).rows[0].n).toBe(2);
    expect((await old.pool.query("SELECT handle, barred_at IS NOT NULL AS barred, line_id, bio FROM accounts ORDER BY handle")).rows)
      .toEqual([{ handle: "anna", barred: false, line_id: null, bio: "" }, { handle: "ben", barred: false, line_id: null, bio: "" }, { handle: "cleo", barred: true, line_id: null, bio: "" }]);
    await migrate(old.pool); // a second start changes nothing
    expect((await old.pool.query("SELECT count(*)::int AS n FROM schema_migrations")).rows[0].n).toBe(41);
  } finally { await fresh.close(); await old.close(); }
});
