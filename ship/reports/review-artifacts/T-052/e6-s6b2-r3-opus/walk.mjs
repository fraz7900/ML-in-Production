// Follows the guide's restore steps on a database made to look restored, then starts the REAL program without any hook.
// usage: walk.mjs <off|all>. Own schema walk_<mode> in my database; compares every row of every table before and after.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { migrate } from "../../projects/yaarian/services/backend/src/db.ts";

const { Pool } = createRequire(process.cwd() + "/package.json")("pg");
const mode = process.argv[2], schema = "walk_" + mode, DB = "yaarian_t052s6r3o_test";
if (mode !== "off" && mode !== "all") throw new Error("mode");
const base = new URL("postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/" + DB);
const admin = new Pool({ connectionString: base.href, max: 1 });
await admin.query(`CREATE SCHEMA ${schema}`);
await admin.end();
base.searchParams.set("options", `-c search_path=${schema}`);
const pool = new Pool({ connectionString: base.href });
const sql = async (text) => (await pool.query(text)).rows;
await migrate(pool);

const id = (p, n) => p + "_" + n.padEnd(24, "0");
const A = (n) => `'${id("acct", n)}'`;
await sql(`INSERT INTO accounts (id, handle, terms_version, declared_adult) SELECT * FROM (VALUES
  ${["a", "b", "c", "d", "e", "f", "g"].map((n) => `(${A(n)}, 'h_${n}', current_date, true)`).join(",")}) v`);
await sql(`INSERT INTO friendships (id, account_a, account_b, since, warmed_up_at, removed_at) VALUES
  ('ended40', ${A("a")}, ${A("b")}, now()-interval '90 days', now(), now()-interval '40 days'),
  ('ended31', ${A("c")}, ${A("d")}, now()-interval '90 days', now(), now()-interval '31 days'),
  ('living', ${A("e")}, ${A("f")}, now()-interval '90 days', now(), NULL)`);
await sql(`INSERT INTO messages (id, friendship_id, sender, text, sent_at) VALUES
  ('m40','ended40',${A("a")},'x',now()-interval '41 days'),
  ('m31','ended31',${A("c")},'x',now()-interval '33 days'), ('mliv','living',${A("e")},'x',now()-interval '33 days')`);
await sql(`INSERT INTO consents (friendship_id, account_id) VALUES
  ('ended31',${A("c")}),('living',${A("e")}),('living',${A("f")})`);
await sql(`INSERT INTO calls (id, friendship_id, caller, callee, state, created_at, ring_expires_at) VALUES
  ('${id("call", "x")}','ended31',${A("c")},${A("d")},'declined',now()-interval '33 days',now()-interval '33 days')`);
await sql(`INSERT INTO friend_requests (id, sender, recipient, intro_prompt_id, status, created_at, expires_at) VALUES
  ('fr_declined',${A("a")},${A("e")},'new_here','declined',now()-interval '50 days',now()-interval '36 days'),
  ('fr_pending',${A("b")},${A("e")},'new_here','pending',now()-interval '40 days',now()-interval '26 days')`);
const R = (n) => `'${id("rpt", n)}'`;
// lost: kept after the backup, urgent so that it is the first line; left: ordinary; closedlost: closed already in the backup.
await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until) VALUES
  (${R("lost")},${A("a")},${A("b")},'profile','threats_or_violence',now()-interval '45 days',now()-interval '15 days'),
  (${R("left")},${A("c")},${A("d")},'profile','other',now()-interval '45 days',now()-interval '15 days'),
  (${R("fresh")},${A("e")},${A("g")},'profile','other',now()-interval '5 days',now()+interval '25 days')`);
await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, retain_until, opened_at, closed_at,
  closed_by, outcome) VALUES (${R("closedlost")},${A("f")},${A("g")},'profile','other',now()-interval '45 days',
  now()-interval '15 days',now()-interval '44 days',now()-interval '44 days','s1','no_breach')`);
await sql(`INSERT INTO reports (id, reporter, target, context, category, created_at, preserved, preserved_at, retain_until) VALUES
  (${R("kept")},${A("b")},${A("c")},'profile','other',now()-interval '500 days',true,now()-interval '400 days',now()-interval '10 days')`);
const talk = (n, status, closed) => `('${id("treq", n)}','practice',${A(n)},${A("g")},'en','practice_short','${status}',false,
  gen_random_uuid()::text,now()-interval '33 days',now()-interval '33 days'+interval '1 minute',
  ${closed ? "now()-interval '33 days'+interval '30 seconds'" : "NULL"})`;
await sql(`INSERT INTO talk_requests (id,kind,requester,recipient,language,prompt_id,status,held,idempotency_key,created_at,
  expires_at,closed_at) VALUES ${talk("a", "cancelled", true)}, ${talk("b", "accepted", true)}, ${talk("c", "pending", false)}`);
await sql(`INSERT INTO invitations (code_hash, created_at, expires_at) VALUES
  (repeat('a',64),now()-interval '40 days',now()-interval '33 days'), (repeat('b',64),now()-interval '1 day',now()+interval '6 days')`);
await sql(`INSERT INTO account_erasures (account_id, asked_at, due_at, sign_in_hash, sign_in_kept_until) VALUES
  (${A("g")},now()-interval '33 days',now()-interval '3 days','old',now()-interval '32 days')`);
await sql(`INSERT INTO sessions (token_hash, account_id, expires_at) VALUES
  ('dead',${A("a")},now()-interval '3 days'),('alive',${A("e")},now()+interval '30 days')`);
await sql(`INSERT INTO livekit_inbox (event_id, kind, event_created_at, state, completed_at) VALUES
  ('ev','room_started',1,'done',now()-interval '33 days')`);
await sql(`INSERT INTO blocks VALUES (${A("a")},${A("g")})`);
await sql("UPDATE erase_line SET line = now() - interval '34 days'");

const tables = (await sql(`SELECT table_name AS t FROM information_schema.tables
  WHERE table_schema='${schema}' AND table_type='BASE TABLE' ORDER BY 1`)).map((r) => r.t);
const image = async () => {
  const all = {};
  for (const t of tables) all[t] = (await sql(`SELECT to_jsonb(x) AS r FROM ${t} x`)).map(({ r }) => r);
  return all;
};
const key = (r) => r.code_hash ?? r.token_hash ?? r.event_id ?? r.filename
  ?? (r.friendship_id && !r.id ? r.friendship_id + "/" + r.account_id : r.id ?? r.account_id ?? r.kind ?? r.n ?? "row");
function diff(before, after, label) {
  console.log(`== ${label}`);
  let any = false;
  const say = (line) => { any = true; console.log("  " + line); };
  for (const t of tables) {
    const was = new Map(before[t].map((r) => [String(key(r)), r])), now = new Map(after[t].map((r) => [String(key(r)), r]));
    for (const [k, r] of was) {
      const s = now.get(k);
      if (!s) { say(`${t} ROW GONE ${k}`); continue; }
      const cols = Object.keys(r).filter((c) => JSON.stringify(r[c]) !== JSON.stringify(s[c]));
      if (cols.length) say(`${t} ${k}: ${cols.map((c) => `${c} ${JSON.stringify(r[c])} -> ${JSON.stringify(s[c])}`).join(", ")}`);
    }
    for (const k of now.keys()) if (!was.has(k)) say(`${t} row new ${k}`);
  }
  if (!any) console.log("  nothing changed");
}

const env = { PATH: process.env.PATH, DEPLOY_ENV: "development", DATABASE_URL: base.href, PORT: "0", CONSENT_ERA: "9", ERASING: mode };
const command = (...args) => {
  const r = spawnSync(process.execPath, ["--import", "tsx", "src/safety/erase/main.ts", ...args],
    { env, encoding: "utf8", timeout: 70_000 });
  console.log(`$ erase ${args.join(" ")} -> exit ${r.status}\n${(r.stdout + r.stderr).replace(/^/gm, "  ")}`);
};

const start = await image();
if (mode === "off") {
  const staff = spawnSync("python3", ["-I", new URL("staff.py", import.meta.url).pathname, base.href],
    { encoding: "utf8", timeout: 90_000 });
  console.log(`$ staff -> exit ${staff.status}\n${(staff.stdout + staff.stderr).replace(/^/gm, "  ")}`);
}
const kept = await image();
diff(start, kept, "after the staff command, server stopped");
await sql("ANALYZE");
command("check");
command("dry-run");
command("go-on");
diff(kept, await image(), "after ANALYZE, check, dry-run and go-on without --yes");
command("go-on", "--yes");
command("check");
command("dry-run");
const ready = await image();
diff(kept, ready, "after go-on --yes");

const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], { env, stdio: ["ignore", "pipe", "pipe"] });
let out = "";
for (const s of [child.stdout, child.stderr]) s.on("data", (b) => { out += b; });
const exit = new Promise((r) => child.once("exit", r));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
try {
  for (let i = 0; i < 300 && !out.includes('{"commit":'); i += 1) await wait(100);
  await wait(2_500);
  const early = await image();
  diff(ready, early, `ERASING=${mode}, first seconds of the server`);
  await wait(68_000); // the small clean and the loop's own first turn come after a minute
  diff(early, await image(), `ERASING=${mode}, after its first minute`);
} finally {
  child.kill("SIGTERM");
  console.log("server exit", await exit, "log:", out.trim());
}
await pool.end();
