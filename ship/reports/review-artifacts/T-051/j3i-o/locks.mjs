// Lock scan side by side: 27c2e354, e25fc882, 7fae2485 (J3h), e13b55f1 (head). From anywhere: node data/j3i-o/locks.mjs
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const HERE = fileURLToPath(new URL(".", import.meta.url));
const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const REL = "projects/yaarian/services/backend/src/";
const refs = ["27c2e354", "e25fc882", "7fae2485", "e13b55f1"];
const scans = [];
for (const ref of refs) {
  writeFileSync(`${HERE}${ref}.mts`, execFileSync("git", ["show", `${ref}:${REL}lock-sites.ts`], { cwd: ROOT }));
  scans.push(await import(`./${ref}.mts`));
}
const real = new Map();
for (const entry of readdirSync(ROOT + REL, { recursive: true, encoding: "utf8" })) {
  if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
  real.set(entry, readFileSync(ROOT + REL + entry, "utf8"));
}
for (const [i, s] of scans.entries()) console.log(refs[i], "files", real.size, "sites", [...real].flatMap(([f, t]) => s.scanSource(f, t)).length, "violations", s.s0Violations(real).length);

const hits = (scan, table, file, code) => scan.s0Violations(new Map([[file, `${real.get(file) ?? ""}\n${code}\n`]])).filter((v) => v.rule.includes(table)).length;
const q = (sql) => `await db.query(\`${sql}\`);`;
const d = (sql) => `await db.query("${sql}");`;
const show = (list) => list.join("");
const bad = {
  "quoted -- ; DELETE": (t) => q(`SELECT '--'; DELETE FROM ${t} WHERE false`),
  "quoted -- same line": (t) => q(`SELECT '--' AS dash FROM ${t}`),
  "quoted --; same line": (t) => q(`SELECT '--;' FROM ${t}`),
  "CTE quoted -- DELETE": (t) => q(`WITH v AS (SELECT '--') DELETE FROM ${t}`),
  "quoted /* */ around DELETE": (t) => q(`SELECT '/*'; DELETE FROM ${t} WHERE false; SELECT '*/'`),
  "quoted /* only": (t) => q(`SELECT '/*' FROM ${t}`),
  "-- after": (t) => q(`DELETE FROM ${t} WHERE note = '--'`),
  "UPDATE note --": (t) => q(`UPDATE ${t} SET note = '--' WHERE x`),
  "530 -- line DELETE": (t) => q(`-- tidy up\n DELETE FROM ${t}`),
  "530 -- line UPDATE": (t) => q(`-- tidy up\n UPDATE ${t} SET x = NULL`),
  "530 before name": (t) => q(`DELETE FROM -- expire old codes\n${t} WHERE false`),
  "530 written \\n": (t) => d(`-- tidy up\\n DELETE FROM ${t}`),
  "530 written before name": (t) => d(`DELETE FROM -- old\\n${t}`),
  "written \\r\\n": (t) => d(`DELETE FROM -- old\\r\\n${t}`),
  "CRLF": (t) => q(`DELETE FROM -- old\r\n${t}`),
  "lone CR": (t) => q(`DELETE FROM -- old\r${t}`),
  "-- with ;": (t) => q(`-- a; b\nDELETE FROM ${t}`),
  "DELETE -- a; b, name": (t) => q(`DELETE FROM -- a; b\n${t}`),
  "DELETE /* a; b */ name": (t) => q(`DELETE FROM /* a; b */ ${t}`),
  "-- with ; between, quoted -- later": (t) => q(`DELETE FROM -- a; b\n${t} WHERE note = '--'`),
  "quoted -- then ; comment in write": (t) => q(`WITH v AS (SELECT '--') DELETE FROM /* a; b */ ${t}`),
  "unfinished /*": (t) => q(`/* DELETE FROM ${t}`),
  "/* */ quoted around": (t) => q(`SELECT '/*' FROM ${t} WHERE p <> '*/'`),
  "template i--": (t) => q(`SELECT ${"${i--}"} FROM ${t}`),
  "template quote --": (t) => q(`SELECT ${"${flag ? \"'--'\" : \"''\"}"} FROM ${t}`),
  "comment, two backslashes n": (t) => d(`DELETE FROM -- a\\\\n${t}`),
  "comment \\x0a": (t) => d(`-- a\\x0aDELETE FROM ${t}`),
  "break in name": (t) => q(`DELETE FROM ${t.slice(0, 5)}\\\n${t.slice(5)}`),
  "ONLY public quoted": (t) => q(`DELETE FROM ONLY public."${t}"`),
  "TRUNCATE": (t) => q(`TRUNCATE ${t}`),
  "name only in comment": (t) => q(`SELECT 1 /* ${t} */`),
  "name only in -- comment": (t) => q(`SELECT 1 -- ${t}\n`),
};
console.log("\nA. forbidden SQL: case | invitations", refs.join(" "), "| erasures in calls/routes, staff/decide, small-clean");
for (const [name, make] of Object.entries(bad)) {
  const inv = scans.map((s) => hits(s, "invitations", "calls/routes.ts", make("invitations")));
  const era = ["calls/routes.ts", "staff/decide.ts", "auth/small-clean.ts"].map((f) => scans.map((s) => hits(s, "account_erasures", f, make("account_erasures"))));
  const weaker = [inv, ...era].some((row) => row.slice(0, 3).some((n) => n > row[3]));
  console.log(name.padEnd(36), show(inv), "|", era.map(show).join(" "), weaker ? "<-- head weaker" : "");
}

const LOCKED = "UPDATE account_erasures SET sign_in_hash = NULL WHERE account_id IN (SELECT account_id FROM account_erasures WHERE purge_at < now() FOR UPDATE SKIP LOCKED)";
const READ = "SELECT account_id FROM account_erasures WHERE purge_at < now()";
const good = {
  "small-clean: plain locked update": ["auth/small-clean.ts", q(LOCKED)],
  "small-clean: -- note": ["auth/small-clean.ts", q(`-- take the old rows\n${LOCKED}`)],
  "small-clean: -- note; more": ["auth/small-clean.ts", q(`-- take the old rows; others wait\n${LOCKED}`)],
  "small-clean: -- names table and UPDATE, no ;": ["auth/small-clean.ts", q(`-- UPDATE account_erasures row by row\n${LOCKED}`)],
  "small-clean: -- names table and UPDATE; more": ["auth/small-clean.ts", q(`-- UPDATE account_erasures row by row; never wait\n${LOCKED}`)],
  "small-clean: ; in a comment inside, before the lock": ["auth/small-clean.ts", q("UPDATE account_erasures SET sign_in_hash = NULL WHERE account_id IN (SELECT account_id FROM account_erasures\n -- old ones only; a busy row waits for the next round\n FOR UPDATE SKIP LOCKED)")],
  "small-clean: ; in a trailing comment": ["auth/small-clean.ts", q(`${LOCKED} -- done; next`)],
  "small-clean: comment inside FOR UPDATE": ["auth/small-clean.ts", q("UPDATE account_erasures SET x = NULL WHERE id IN (SELECT id FROM account_erasures FOR UPDATE /* no wait */ SKIP LOCKED)")],
  "small-clean: comment inside SKIP LOCKED --": ["auth/small-clean.ts", q("UPDATE account_erasures SET x = NULL WHERE id IN (SELECT id FROM account_erasures FOR UPDATE -- no wait\n SKIP LOCKED)")],
  "small-clean: read with 'no UPDATE' comment": ["auth/small-clean.ts", q(`-- no UPDATE here\n${READ}`)],
  "staff/read: plain read": ["staff/read.ts", q(READ)],
  "staff/read: -- note": ["staff/read.ts", q(`-- the open ones\n${READ}`)],
  "staff/read: -- note; more": ["staff/read.ts", q(`-- the open ones; oldest first\n${READ}`)],
  "staff/read: -- UPDATE in comment": ["staff/read.ts", q(`-- small-clean does the UPDATE\n${READ}`)],
  "staff/read: /* delete */ in comment": ["staff/read.ts", q(`${READ} /* the ones to delete next */`)],
  "staff/read: -- to delete; oldest": ["staff/read.ts", q(`-- rows to delete; oldest first\n${READ}`)],
  "staff/decide: insert with comment 'no update'": ["staff/decide.ts", q("INSERT INTO account_erasures (account_id) VALUES ($1) -- never update an old one\nON CONFLICT DO NOTHING")],
  "delete-account: insert, comment before": ["auth/delete-account.ts", q("-- the delete itself comes later\nINSERT INTO account_erasures (account_id) VALUES ($1)")],
  "friends: other table, comment names invitations": ["friends.ts", q("-- not the invitations table\nSELECT 1 FROM friend_requests")],
  "friends: other table, comment names account_erasures": ["friends.ts", q("SELECT 1 FROM accounts /* account_erasures is read by staff */")],
};
console.log("\nB. allowed SQL (0 is right):", refs.join(" "), "(27c2e354 has no erasure rule)");
for (const [name, [file, code]] of Object.entries(good)) {
  const table = code.includes("invitations") ? "invitations" : "account_erasures";
  const row = scans.map((s) => hits(s, table, file, code));
  const rule = scans[3].s0Violations(new Map([[file, `${real.get(file) ?? ""}\n${code}\n`]])).find((v) => v.rule.includes(table));
  console.log(name.padEnd(56), show(row), rule ? JSON.stringify(rule) : "");
}

// TypeScript comments beside a query must not matter.
console.log("ts comment", hits(scans[3], "account_erasures", "staff/read.ts", `// UPDATE account_erasures; later\n${q(READ)}`));

const only = (scan, code) => scan.s0Violations(new Map([["calls/routes.ts", code]])).filter((v) => v.rule.includes("invitations")).length;
const literal = /`(?:\\[\s\S]|[^`\\])*`|"(?:\\[\s\S]|[^"\\\n])*"/g;
let tried = 0;
const lost = [];
for (const [file, source] of real) for (const [text] of source.matchAll(literal)) {
  for (const m of text.matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+(?!SKIP|SET|OF)([a-z_]+)\b/g)) {
    const at = m.index + m[0].length - m[1].length;
    const code = `await db.query(${text.slice(0, at)}invitations${text.slice(at + m[1].length)});`;
    tried += 1;
    if (scans.slice(0, 3).some((s) => only(s, code) > only(scans[3], code))) lost.push([file, text.slice(0, 120)]);
  }
}
console.log("\nreal texts tried", tried, "seen by an older version and not by head", lost.length, JSON.stringify(lost));
const marks = [...real].flatMap(([f, s]) => [...s.matchAll(literal)].filter(([t]) => /--|\/\*/.test(t)).map(([t]) => `${f}: ${t.slice(0, 100)}`));
console.log("texts of src with a comment marker", marks.length, JSON.stringify(marks));
