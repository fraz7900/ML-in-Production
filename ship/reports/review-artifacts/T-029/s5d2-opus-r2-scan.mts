// Round 2: the round-1 scan inputs plus LOCK / bracket forms, each version's rules on its own sources.
// Usage: node s5d2-opus-r2-scan.mts <dir holding head/ mid/ parent/ (git archive of 5c09416, eec662b, 1790312)>
import { readdirSync, readFileSync } from "node:fs";
const base = `${process.argv[2]}/`;
const src = (v: string) => `${base}${v}/projects/yaarian/services/backend/src/`;
const H = (await import(`${src("head")}lock-sites.ts`)).s0Violations;
const P = (await import(`${src("parent")}lock-sites.ts`)).s0Violations;
const M = (await import(`${src("mid")}lock-sites.ts`)).s0Violations;
const load = (v: string) => new Map<string, string>(readdirSync(src(v), { recursive: true, encoding: "utf8" })
  .filter((e) => e.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(e)).map((e) => [e, readFileSync(src(v) + e, "utf8")]));
const h = load("head"), p = load("parent"), m = load("mid");
const ids = (vs: any[]) => [...new Set(vs.map((x) => x.rule.split(" ")[0]))].join(",") || "-";
const show = (name: string, f: string, edit: (s: string) => string) => {
  const c = edit(m.get(f)!);
  const a = edit(h.get(f)!); const b = edit(p.get(f)!);
  if (a === h.get(f) || b === p.get(f)) console.log("NOT APPLIED", name);
  const [x, y, z] = [ids(H(new Map(h).set(f, a))), ids(M(new Map(m).set(f, c))), ids(P(new Map(p).set(f, b)))];
  console.log(`${x === y ? "  " : "! "}${name.padEnd(50)} head=${x}  mid=${y}  parent=${z}`);
};
console.log("files", h.size, "excluded", readdirSync(src("head"), { recursive: true, encoding: "utf8" }).filter((e) => e.endsWith(".ts") && !/\.test\.ts$/.test(e) && !h.has(e)).join(" "));
console.log("clean", ids(H(h)), ids(M(m)), ids(P(p)));
const q = (sql: string) => `\nexport const bad = (db: never) => db.query(${JSON.stringify(sql)});\n`;
const miss: string[] = [];
for (const f of h.keys()) for (const sql of ["DELETE FROM accounts WHERE id = $1", "SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", "SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE"]) {
  if (!H(new Map(h).set(f, h.get(f)! + q(sql))).some((x: any) => x.rule.startsWith("S5d-2") && x.file === f)) miss.push(`${f}:${sql.slice(0, 6)}`);
}
console.log("append misses:", miss.join(" ") || "none");
const S: Record<string, string> = {
  cte_update: "WITH u AS (UPDATE accounts SET status = 'x' WHERE id = $1 RETURNING id) SELECT * FROM u",
  cte_delete: "WITH d AS (DELETE FROM accounts WHERE id = $1 RETURNING id) SELECT * FROM d",
  cte_delete_space: "WITH d AS ( DELETE FROM accounts WHERE id = $1 RETURNING id) SELECT * FROM d",
  cte_upsert: "WITH d AS (INSERT INTO accounts (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET status='x' RETURNING id) SELECT * FROM d",
  cte_fu: "WITH d AS (SELECT id FROM accounts WHERE id = $1 FOR UPDATE) SELECT * FROM d",
  cte_comma_fu: "WITH d AS (SELECT 1 FROM calls c, accounts a WHERE a.id = c.caller FOR UPDATE) SELECT * FROM d",
  join_then_comma: "SELECT 1 FROM calls c JOIN friendships f ON f.id = c.friendship_id, accounts a WHERE a.id = c.caller FOR UPDATE",
  paren_from: "SELECT 1 FROM (accounts a JOIN calls c ON c.caller = a.id) FOR UPDATE",
  only_fu: "SELECT 1 FROM ONLY accounts WHERE id = $1 FOR UPDATE",
  star_fu: "SELECT 1 FROM accounts* WHERE id = $1 FOR UPDATE",
  lateral: "SELECT 1 FROM calls c JOIN LATERAL (SELECT id FROM accounts WHERE id = c.caller FOR UPDATE) a ON true",
  of_alias: "SELECT 1 FROM calls c JOIN accounts a ON a.id = c.caller FOR KEY SHARE OF a",
  sql_comment: "SELECT 1 FROM accounts WHERE id = $1 FOR /* x */ UPDATE",
  update_plain: "UPDATE accounts SET status = 'x' WHERE id = $1",
  update_key: "UPDATE accounts SET id = $2 WHERE id = $1",
  truncate: "TRUNCATE accounts CASCADE",
  semicolon: "SELECT 1; DELETE FROM accounts WHERE id = $1",
  subquery_legal: "SELECT 1 FROM calls WHERE caller IN (SELECT id FROM accounts WHERE status = 'active') FOR UPDATE",
  of_other_legal: "SELECT 1 FROM calls c JOIN accounts a ON a.id = c.caller FOR UPDATE OF c",
};
const KEY = 'await lockCallKey(db, pair, "exclusive");';
for (const [n, sql] of Object.entries(S)) {
  show(`chat.ts ${n}`, "chat.ts", (s) => s + q(sql));
  show(`  POST calls ${n}`, "calls/routes.ts", (s) => s.replace(KEY, () => `${KEY}\n await db.query(${JSON.stringify(sql)}, [me]);`));
  show(`  rooms/sweep ${n}`, "rooms/sweep.ts", (s) => s + q(sql));
}
const MEM = 'await lockPairKeys(db, [a, b], "exclusive");';
const READ = "const accounts = await readAccounts(db, me, target);";
show("legal message 'lock both accounts' chat", "chat.ts", (s) => s + '\nexport const m = () => { throw new Error("could not lock both accounts"); };');
show("legal message in calls", "calls/routes.ts", (s) => s + '\nexport const m = () => { throw new Error("could not lock both accounts"); };');
show("legal variable activeFriendship", "chat.ts", (s) => s + "\nexport const m = (activeFriendship: string) => activeFriendship.length;");
show("split FU chat", "chat.ts", (s) => s + '\nexport const m = (db: any) => db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR UPDATE");');
show("split FU report", "safety/routes.ts", (s) => s.replace(READ, () => `${READ}\n await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR UPDATE", [me]);`));
for (const mode of ["UPDATE", "NO KEY UPDATE", "KEY SHARE", "SHARE"]) {
  show(`split ${mode} join (2561)`, "rooms/join-check.ts", (s) => s.replace('"shared", limit);', () => `"shared", limit);\n await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR ${mode}", [parties.caller]);`));
}
show("own-row with $2", "consent/routes.ts", (s) => s.replace("WHERE id = $1 FOR NO KEY UPDATE", () => "WHERE id = $2 FOR NO KEY UPDATE"));
show("own-row FOR UPDATE", "consent/routes.ts", (s) => s.replace("FOR NO KEY UPDATE\"", "FOR UPDATE\""));
show("helper by value chat (2563)", "chat.ts", (s) => s + "\nexport const m = [db].map(shareAccountRows);");
show("membership arg-order FU", "db.ts", (s) => s.replace(MEM, () => `${MEM}\n for (const id of [a, b]) await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [id]);`));
show("lockMembership shared", "db.ts", (s) => s.replace(MEM, MEM.replace("exclusive", "shared")));
show("lockPairKeys DESC", "db.ts", (s) => s.replace("ORDER BY lock_seq", "ORDER BY lock_seq DESC"));
show("lockCallKey renamed in db.ts + FU in chat", "db.ts", (s) => s.replace("function lockCallKey(", "function lockCallKeyX(") + q(S.cte_fu!));
show("deliver callback hidden delete", "chat.ts", (s) => `${s}\nexport function w(deliver: any) { deliver([1], async () => { await hid(null as never); }); }\nexport async function hid(db: never) { await db.query("DELETE FROM accounts"); }`);

const lit = (body: string) => `\nexport const bad = (db: any) => db.query(${body});\n`;
const EXTRA: Record<string, string> = {
  lock_plain: '"LOCK TABLE accounts IN SHARE MODE"', lock_notable: '"LOCK accounts"', lock_lower: '"lock table accounts"',
  lock_only: '"LOCK TABLE ONLY accounts"', lock_schema: '"LOCK TABLE public.accounts"', lock_list: '"LOCK TABLE calls, accounts IN SHARE MODE"',
  lock_quoted: "'LOCK TABLE \"accounts\"'", lock_leading_spaces: '"   LOCK TABLE accounts"', lock_template_newline: "`\n    LOCK TABLE accounts\n    IN SHARE MODE`",
  lock_template_split: "`\n LOCK\n TABLE\n accounts`", lock_after_semicolon: '"SET LOCAL lock_timeout = 1; LOCK TABLE accounts"',
  lock_template_semicolon: "`SELECT 1;\n  LOCK TABLE accounts`", lock_escaped_newline: '"\\n LOCK TABLE accounts"',
  lock_block_comment: '"/* x */ LOCK TABLE accounts"', lock_line_comment: "`-- take it\n LOCK TABLE accounts`", lock_line_comment_semicolon: "`-- a; b\n LOCK TABLE accounts`",
  lock_do_block: '"DO $$ BEGIN LOCK TABLE accounts; END $$"', lock_after_interp: "`${pre} LOCK TABLE accounts`",
  lock_concat: '"LOCK TABLE " + "accounts"',
  legal_text_update: '"please update accounts first"', legal_text_paren_update: '"failed (update accounts)"', legal_text_lock_start: '"lock both accounts first"',
  legal_text_delete: '"cannot delete from accounts"', legal_lock_other: '"LOCK TABLE calls"', legal_for_update_col: '"SELECT 1 FROM accounts WHERE id = $1"',
  update_after_comment: '"/* x */ UPDATE accounts SET status = 1"', update_only_cte: '"WITH u AS ( UPDATE ONLY public.accounts SET status = 1) SELECT 1"',
};
for (const [n, body] of Object.entries(EXTRA)) {
  for (const f of ["chat.ts", "calls/routes.ts", "rooms/sweep.ts", "consent/routes.ts"]) show(`${n} ${f}`, f, (s) => s + lit(body));
  show(`${n} REPORT route`, "safety/routes.ts", (s) => s.replace(READ, () => `${READ}\n await db.query(${body});`));
}
