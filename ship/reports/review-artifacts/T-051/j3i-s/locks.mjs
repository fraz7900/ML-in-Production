// Lock scan: 27c2e354, 7fae2485fc882 and head side by side. From services/backend: node --import tsx ../../../../data/j3i-s/locks.mjs
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { s0Violations as head, scanSource } from "../../projects/yaarian/services/backend/src/lock-sites.ts";
import { s0Violations as base } from "./base27-lock-sites.ts";
import { s0Violations as before } from "./7fae2485.mts";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const real = new Map();
for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
  if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
  real.set(entry, readFileSync(SRC + entry, "utf8"));
}
console.log("files", real.size, "sites", [...real].flatMap(([f, s]) => scanSource(f, s)).length,
  "violations head", head(real).length, "7fae2485", before(real).length, "27c", base(real).length);

// Both rules look at one file at a time, so only the changed file is scanned (all 80 for every case takes minutes).
const hits = (scan, table, file, code) => scan(new Map([[file, `${real.get(file) ?? ""}\n${code}\n`]]))
  .filter((v) => v.rule.includes(table)).length;
const q = (sql) => `await db.query(\`${sql}\`);`;
const d = (sql) => `await db.query("${sql}");`;
const cases = {
  "530 -- line, DELETE": (t) => q(`-- tidy up\n DELETE FROM ${t}`),
  "530 -- line, UPDATE": (t) => q(`-- tidy up\n UPDATE ${t} SET x = NULL`),
  "530 -- before name": (t) => q(`DELETE FROM -- expire old codes\n${t} WHERE false`),
  "530 written \\n": (t) => d(`-- tidy up\\n DELETE FROM ${t}`),
  "530 written \\n before name": (t) => d(`DELETE FROM -- old\\n${t}`),
  "530 written \\r\\n": (t) => d(`DELETE FROM -- old\\r\\n${t}`),
  "530 real CRLF": (t) => q(`DELETE FROM -- old\r\n${t}`),
  "real lone CR": (t) => q(`DELETE FROM -- old\r${t}`),
  "530 read, -- above": (t) => q(`SELECT 1 -- note\n FROM ${t}`),
  "-- with ; in it": (t) => q(`-- a; b\nDELETE FROM ${t}`),
  "-- with /* in it": (t) => q(`-- a /* b\nDELETE FROM ${t} -- */`),
  "/* with -- in it": (t) => q(`/* -- */ DELETE FROM ${t}`),
  "unfinished /*": (t) => q(`/* DELETE FROM ${t}`),
  "/* in quoted value, no end": (t) => q(`UPDATE x SET p = '/*' FROM ${t}`),
  "/* */ around, both quoted": (t) => q(`SELECT '/*' FROM ${t} WHERE p <> '*/'`),
  "-- quoted, next line": (t) => q(`SELECT '--' AS dash\nFROM ${t}`),
  "-- quoted, SAME line": (t) => q(`SELECT '--' AS dash FROM ${t}`),
  "-- quoted, SAME line, write": (t) => q(`WITH v AS (SELECT '--') DELETE FROM ${t}`),
  "-- quoted after the name": (t) => q(`UPDATE ${t} SET note = '--' WHERE x`),
  "template ${} before": (t) => q(`${"${head}"} DELETE FROM ${t}`),
  "template ${i--}": (t) => q(`SELECT ${"${i--}"} FROM ${t}`),
  "template ${} in a comment line": (t) => q(`-- ${"${why}"}\nDELETE FROM ${t}`),
  "nested template": (t) => q(`SELECT 1 ${"${on ? `-- x\\n` : ``}"} FROM ${t}`),
  "escaped line break": (t) => q(`DELETE FROM \\\n${t}`),
  "escaped break inside name": (t) => q(`DELETE FROM ${t.slice(0, 5)}\\\n${t.slice(5)}`),
  "comment, two backslashes n": (t) => d(`DELETE FROM -- a\\\\n${t}`),
  "comment, \\x0a": (t) => d(`DELETE FROM -- a\\x0a${t}`),
  "written \\t": (t) => d(`DELETE\\tFROM\\t${t}`),
  "ONLY, quoted, public": (t) => q(`DELETE FROM ONLY public."${t}"`),
  "TRUNCATE": (t) => q(`TRUNCATE ${t}`),
  "joined text": (t) => `await db.query("-- a " + "DELETE FROM ${t}");`,
  "name only in a comment": (t) => q(`SELECT 1 /* ${t} */`),
  "import path": (t) => `import "./${t}.js";`,
};
console.log("case | invitations 27c 7fae2485 head | erasures (7fae2485 head) calls/routes, staff/decide, small-clean");
for (const [name, make] of Object.entries(cases)) {
  const inv = [base, before, head].map((s) => hits(s, "invitations", "calls/routes.ts", make("invitations")));
  const era = ["calls/routes.ts", "staff/decide.ts", "auth/small-clean.ts"].map((f) =>
    [before, head].map((s) => hits(s, "account_erasures", f, make("account_erasures"))).join(""));
  console.log(name, "|", inv.join(" "), "|", era.join(" "), inv[2] < inv[0] ? "  <-- weaker than 27c2e354" : "");
}
const own = {
  "valid lock": q("WITH v AS (SELECT 1 FROM account_erasures FOR UPDATE SKIP LOCKED) UPDATE account_erasures SET x = NULL"),
  "valid lock, -- between its words": q("WITH v AS (SELECT 1 FROM account_erasures FOR UPDATE -- x\n SKIP LOCKED) UPDATE account_erasures SET x = NULL"),
  "lock only in -- comment": q("-- FOR UPDATE SKIP LOCKED\nUPDATE account_erasures SET x = NULL"),
  "lock only in /* */": q("UPDATE account_erasures SET x = NULL /* FOR UPDATE SKIP LOCKED */"),
  "write word only in -- comment": q("-- UPDATE later\nSELECT 1 FROM account_erasures"),
};
for (const [name, code] of Object.entries(own)) {
  console.log("small-clean,", name, "| 7fae2485", hits(before, "account_erasures", "auth/small-clean.ts", code), "head", hits(head, "account_erasures", "auth/small-clean.ts", code));
}

// Every real text of src with a table word replaced by `invitations`, one at a time, put in calls/routes.ts: where does head see less than 27c2e354?
const only = (scan, code) => scan(new Map([["calls/routes.ts", code]])).filter((v) => v.rule.includes("invitations")).length;
let tried = 0;
const lost = [];
const literal = /`(?:\\[\s\S]|[^`\\])*`|"(?:\\[\s\S]|[^"\\\n])*"/g;
for (const [file, source] of real) {
  for (const [text] of source.matchAll(literal)) {
    for (const m of text.matchAll(/\b(?:FROM|INTO|UPDATE|JOIN)\s+(?!SKIP|SET|OF)([a-z_]+)\b/g)) {
      const at = m.index + m[0].length - m[1].length;
      const code = `await db.query(${text.slice(0, at)}invitations${text.slice(at + m[1].length)});`;
      tried += 1;
      if (only(head, code) < only(base, code)) lost.push([file, text.slice(0, 160)]);
    }
  }
}
console.log("real texts tried", tried, "seen by 27c2e354 and not by head", lost.length, JSON.stringify(lost));
const dashes = [...real].flatMap(([f, s]) => [...s.matchAll(literal)].filter(([t]) => /--|\/\*/.test(t)).map(([t]) => `${f}: ${t.slice(0, 120)}`));
console.log("texts of src with -- or /*:", dashes.length, JSON.stringify(dashes, null, 1));
