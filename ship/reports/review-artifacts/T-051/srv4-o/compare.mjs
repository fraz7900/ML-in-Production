// Base scan against head scan: the real tree, then every form x every kind of file x every writing of the literal.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { s0Violations as base } from "./base-lock-sites.ts";
import { s0Violations as head } from "../../projects/yaarian/services/backend/src/lock-sites.ts";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const tree = new Map();
for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
  if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
  tree.set(entry, readFileSync(`${SRC}${entry}`, "utf8"));
}
const key = ({ rule, file, line, text }) => JSON.stringify([rule, file, line, text]);
console.log("real tree: files", tree.size, "base", base(tree).length, "head", head(tree).length);

const READ_ONLY = ["safety/erase/ended.ts", "safety/erase/main.ts", "staff/read.ts"];
const files = ["calls/routes.ts", "profiles.ts", "db.ts", "auth/invitations.ts", "auth/replace.ts", "auth/small-clean.ts",
  "auth/delete-account.ts", "staff/codes.ts", "staff/decide.ts", "safety/erase/loop.ts", ...READ_ONLY];
const T = ["account_erasures", "invitations"];
const forms = T.flatMap((t) => [
  `INSERT INTO ${t} (account_id) VALUES ($1)`, `insert into public.${t} values ($1)`, `INSERT INTO "${t}" VALUES ($1)`,
  `WITH a AS (INSERT INTO ${t} VALUES ($1) RETURNING 1) SELECT * FROM a`, `INSERT INTO staff_log SELECT 1 FROM ${t}`,
  `INSERT INTO ${t} VALUES ($1) ON CONFLICT DO NOTHING`, `INSERT INTO ${t} VALUES ($1) ON CONFLICT (account_id) DO UPDATE SET x = 1`,
  `UPDATE ${t} SET sign_in_hash = NULL`, `UPDATE ONLY ${t} SET sign_in_hash = NULL`, `DELETE FROM ${t}`, `TRUNCATE ${t}`,
  `MERGE INTO ${t} e USING x ON true WHEN MATCHED THEN DELETE`, `COPY ${t} FROM STDIN`, `SELECT 1 FROM ${t}`,
  `SELECT 1 FROM ${t} FOR UPDATE SKIP LOCKED`, `SELECT 1 FROM ${t} FOR UPDATE`,
  `WITH v AS (SELECT 1 FROM ${t} FOR UPDATE SKIP LOCKED) UPDATE ${t} SET sign_in_hash = NULL`,
  `UPDATE accounts SET bio = '' WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM ${t} WHERE account_id = $1)`,
  `INSERT INTO staff_log SELECT 1 WHERE EXISTS (SELECT 1 FROM ${t} WHERE account_id = $1)`,
  `SELECT 1; DELETE FROM ${t}`, `SELECT 1 FROM other`,
]);
const words = ["UPDATE", "INSERT", "FOR UPDATE SKIP LOCKED", "account_erasures", "invitations", "plain", "a;b", "it's"];
const spaces = (sql) => [...sql.matchAll(/ /g)].map((m) => m.index);
function dressed(sql) {
  const out = [["plain", sql], ["lines", sql.replace(/ /g, "\n")]];
  for (const w of words) {
    out.push([`tail /*${w}*/`, `${sql} /* ${w} */`], [`tail --${w}`, `${sql} -- ${w}`], [`head /*${w}*/`, `/* ${w} */ ${sql}`],
      [`head --${w}`, `-- ${w}\n${sql}`]);
    for (const at of spaces(sql)) {
      out.push([`mid${at} /*${w}*/`, `${sql.slice(0, at)} /* ${w} */ ${sql.slice(at + 1)}`],
        [`mid${at} --${w}`, `${sql.slice(0, at)} -- ${w}\n${sql.slice(at + 1)}`]);
    }
  }
  out.push(["quoted --", `SELECT '--'; ${sql}`], ["quoted /* */", `SELECT '/*'; ${sql}; SELECT '*/'`], ["where '--'", `${sql} WHERE n = '--'`]);
  return out;
}
const writings = [
  ["template", (sql) => `await db.query(\`${sql}\`);`],
  ["template \\n", (sql) => `await db.query(\`${sql.replace(/\n/g, "\\n")}\`);`],
  ["double", (sql) => `await db.query(${JSON.stringify(sql)});`],
  ["single", (sql) => `await db.query('${sql.replace(/'/g, "\\'").replace(/\n/g, "\\n")}');`],
  ["continued", (sql) => `await db.query("${sql.replace(/"/g, '\\"').replace(/\n/g, "\\\n")}");`],
  ["beside claim", (sql) => `await claimInvitation(db);\nawait db.query(\`${sql}\`);`],
];

let checked = 0;
const lost = [], extra = new Map(), doubled = [], order = [], wrongNote = [], noteNoComment = new Map();
const stripped = (code) => code; // the text is judged as given
for (const file of files) {
  for (const form of forms) for (const [dress, sql] of dressed(form)) for (const [kind, write] of writings) {
    checked++;
    const sources = new Map([[file, stripped(write(sql))]]);
    const a = base(sources).map(key), hits = head(sources), b = hits.map(key);
    const where = `${file} | ${kind} | ${dress} | ${form}`;
    for (const one of a) if (!b.includes(one)) lost.push(`${where} => ${one}`);
    for (const one of b) if (!a.includes(one)) {
      const allowed = READ_ONLY.includes(file) && /insert/i.test(sql) && /account_erasures/.test(sql);
      const name = `${allowed ? "expected" : "UNEXPECTED"} ${file}`;
      extra.set(name, [...(extra.get(name) ?? []), where]);
    }
    if (new Set(b).size !== b.length && new Set(a).size === a.length) doubled.push(where);
    if (JSON.stringify(a) !== JSON.stringify(b.filter((one) => a.includes(one)))) order.push(where);
    for (const hit of hits) {
      if (hit.note === undefined) continue;
      if (!/--|\/\*/.test(sql)) wrongNote.push(where);
      if (/^quoted|^where/.test(dress)) noteNoComment.set(dress, [...(noteNoComment.get(dress) ?? []), where]);
    }
  }
}
const show = (name, list) => console.log(name, list.length, list.slice(0, 4));
console.log("forms checked", checked);
show("refused at the base, allowed at the head:", lost);
show("doubled:", doubled);
show("order changed:", order);
show("note without any comment mark:", wrongNote);
for (const [name, list] of extra) show(`new at the head, ${name}:`, list);
for (const [name, list] of noteNoComment) show(`note on a REAL statement beside a quoted mark (${name}):`, list);
