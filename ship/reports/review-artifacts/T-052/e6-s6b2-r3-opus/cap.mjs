// One real turn (real clock, real pauses): one ended chat of 1200 messages and one ended pair with 700 calls.
import { createRequire } from "node:module";
import { migrate } from "../../projects/yaarian/services/backend/src/db.ts";
import { createEraseLoop } from "../../projects/yaarian/services/backend/src/safety/erase/loop.ts";
import { runEraseCommand } from "../../projects/yaarian/services/backend/src/safety/erase/main.ts";

const { Pool } = createRequire(process.cwd() + "/package.json")("pg");
const url = new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t052s6r3o_test");
const admin = new Pool({ connectionString: url.href, max: 1 });
await admin.query("CREATE SCHEMA cap");
await admin.end();
url.searchParams.set("options", "-c search_path=cap -c jit=off");
const pool = new Pool({ connectionString: url.href });
const sql = async (text) => (await pool.query(text)).rows;
await migrate(pool);
await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ('acct_a','a',current_date,true),
  ('acct_b','b',current_date,true),('acct_c','c',current_date,true)`);
await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at) VALUES
  ('chat','acct_a','acct_b',now()-interval '90 days',now(),now()-interval '60 hours'),
  ('calls','acct_a','acct_c',now()-interval '90 days',now(),now()-interval '60 hours')`);
await sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at)
  SELECT 'm'||g,'chat','acct_a','x',now()-interval '70 hours' FROM generate_series(1,1200) g`);
await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at)
  SELECT 'call'||g,'calls','acct_a','acct_c','declined',now()-interval '70 hours',now()-interval '70 hours' FROM generate_series(1,700) g`);
await sql("UPDATE erase_line SET line = now() - interval '49 hours'");
const left = async () => (await sql("SELECT (SELECT count(*)::int FROM messages) AS messages, (SELECT count(*)::int FROM calls) AS calls"))[0];
await runEraseCommand(pool, ["dry-run"]);
const [{ era }] = await sql("SELECT era FROM consent_era");
const loop = createEraseLoop({ pool, mode: "all", consentEra: Number(era), warn: (word) => console.log("word", word) });
const before = await left(), began = Date.now();
await loop.tick();
await loop.close();
console.log("before", before, "after ONE turn", await left(), "ms", Date.now() - began);
await pool.end();
