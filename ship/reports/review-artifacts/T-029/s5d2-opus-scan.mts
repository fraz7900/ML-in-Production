// Scanner mutants, head rules on head sources against parent rules on parent sources. Usage: node scan.mts
import { readdirSync, readFileSync } from "node:fs";
const base = new URL(".", import.meta.url).pathname;
const src = (v: string) => `${base}${v}/projects/yaarian/services/backend/src/`;
const H = (await import(`${src("head")}lock-sites.ts`)).s0Violations;
const P = (await import(`${src("parent")}lock-sites.ts`)).s0Violations;
const load = (v: string) => new Map<string, string>(readdirSync(src(v), { recursive: true, encoding: "utf8" })
  .filter((e) => e.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(e)).map((e) => [e, readFileSync(src(v) + e, "utf8")]));
const h = load("head"), p = load("parent");
const ids = (vs: any[]) => [...new Set(vs.map((x) => x.rule.split(" ")[0]))].join(",") || "-";
const show = (name: string, f: string, edit: (s: string) => string) => {
  const a = edit(h.get(f)!); const b = edit(p.get(f)!);
  if (a === h.get(f) || b === p.get(f)) console.log("NOT APPLIED", name);
  console.log(`${name.padEnd(46)} head=${ids(H(new Map(h).set(f, a)))}  parent=${ids(P(new Map(p).set(f, b)))}`);
};
console.log("files", h.size, "excluded", readdirSync(src("head"), { recursive: true, encoding: "utf8" }).filter((e) => e.endsWith(".ts") && !/\.test\.ts$/.test(e) && !h.has(e)).join(" "));
console.log("clean", ids(H(h)), ids(P(p)));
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
