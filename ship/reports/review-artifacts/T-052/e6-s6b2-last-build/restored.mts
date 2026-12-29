// Scratch: a database as a restore of an old backup leaves it, in a schema of my own database, with no server started
// since. `setup <schema> <migrations to leave out at the end>` fills it; `show <schema>` says what stands in it.
import { cpSync, mkdirSync, readdirSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { Pool } from "pg";

import { migrate } from "../../src/db.js";

const [command, schema, leftOut = "0"] = process.argv.slice(2);
if (!/^restored_\w+$/.test(schema ?? "")) throw new Error("schema name");
const url = new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t052s6bn_test");
url.searchParams.set("options", `-c search_path=${schema}`);
const pool = new Pool({ connectionString: url.href });
const run = async (text: string) => (await pool.query(text)).rows;

if (command === "setup") {
  await run(`CREATE SCHEMA ${schema}`);
  let directory = new URL("../../migrations/", import.meta.url);
  if (leftOut !== "0") {
    const older = resolve(`data/t052-s6bn/migrations-${schema}`);
    mkdirSync(older);
    for (const file of readdirSync(directory).filter((name) => name.endsWith(".sql")).sort().slice(0, -Number(leftOut))) {
      cpSync(new URL(file, directory), `${older}/${file}`);
    }
    directory = pathToFileURL(`${older}/`);
  }
  await migrate(pool, directory);
  await run(`INSERT INTO accounts (id, handle, terms_version, declared_adult)
    SELECT 'acct_' || n, 'acct_' || n, current_date, true FROM unnest(ARRAY['a','b','c','d']) n`);
  // Pairs ended 40 and 31 days ago; the line of the backup is 32 days old.
  await run(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at) VALUES
    ('pair_old', 'acct_a', 'acct_b', now() - interval '90 days', now(), now() - interval '40 days'),
    ('pair_new', 'acct_c', 'acct_d', now() - interval '90 days', now(), now() - interval '31 days')`);
  await run(`INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES
    ('m_old', 'pair_old', 'acct_a', 'x', now() - interval '41 days'), ('m_new', 'pair_new', 'acct_c', 'x', now() - interval '32 days')`);
  await run("INSERT INTO consents (friendship_id, account_id) VALUES ('pair_new', 'acct_c')");
  await run(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until) VALUES
    ('report_over', 'acct_a', 'acct_b', 'profile', 'other', now() - interval '45 days', now() - interval '15 days')`);
  if ((await run("SELECT to_regclass('erase_line') AS t"))[0]!.t) await run("UPDATE erase_line SET line = now() - interval '34 days'");
  await run("UPDATE consent_era SET era = 1");
  console.log("set up");
} else if (command === "analyze") {
  await run("ANALYZE");
  console.log("analyzed");
} else {
  console.log(JSON.stringify((await run(`SELECT (SELECT count(*)::int FROM messages) AS messages,
    (SELECT count(*)::int FROM reports) AS reports, (SELECT count(*)::int FROM reports WHERE preserved) AS kept,
    (SELECT count(*)::int FROM consents) AS consents, (SELECT era::int FROM consent_era) AS era,
    (SELECT round(extract(epoch FROM now() - line) / 86400)::int FROM erase_line) AS line_days_old`))[0]));
}
await pool.end();
