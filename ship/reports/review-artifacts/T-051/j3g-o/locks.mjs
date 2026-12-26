// Lock rule: head against the joined server 27c2e354. From services/backend: node --import tsx ../../../../data/j3g-O/locks.mjs
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { s0Violations as head } from "../../projects/yaarian/services/backend/src/lock-sites.ts";
import { s0Violations as base } from "./base-lock-sites.ts";

const SRC = fileURLToPath(new URL("../../projects/yaarian/services/backend/src/", import.meta.url));
const real = new Map();
for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
  if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
  real.set(entry, readFileSync(SRC + entry, "utf8"));
}
const hits = (scan, table, file, code) => scan(new Map([...real, [file, `${real.get(file) ?? ""}\n${code}\n`]]))
  .filter((v) => v.rule.includes(table)).length;
console.log("real files:", "head", head(real).length, "base", base(real).length);

const q = (sql) => `await db.query(\`${sql}\`);`;
const both = {
  "plain read": (t) => q(`SELECT 1 FROM ${t}`),
  "line comment above the name": (t) => q(`SELECT 1 -- note\n FROM ${t}`),
  "line comment first, then DELETE": (t) => q(`-- tidy up\n DELETE FROM ${t}`),
  "line comment first, then UPDATE": (t) => q(`-- tidy up\n UPDATE ${t} SET x = NULL`),
  "written \\n after a line comment": (t) => `await db.query("-- tidy up\\n DELETE FROM ${t}");`,
  "block comment": (t) => q(`DELETE FROM /* x */ ${t}`),
  "quoted name": (t) => q(`DELETE FROM "${t}"`),
  "public.": (t) => q(`DELETE FROM public.${t}`),
  "ONLY": (t) => q(`UPDATE ONLY ${t} SET x = NULL`),
  "written \\n before the name": (t) => `await db.query("DELETE FROM\\n${t}");`,
  "continued line inside the name": (t) => `await db.query("DELETE FROM ${t.slice(0, 5)}\\\n${t.slice(5)}");`,
  "TRUNCATE": (t) => q(`TRUNCATE ${t}`),
  "name only in a comment": (t) => q(`SELECT 1 /* ${t} */`),
  "import path": (t) => `import "./${t}.js";`,
};
console.log("case | invitations base, head | account_erasures head: calls/routes.ts, staff/decide.ts, small-clean.ts");
for (const [name, make] of Object.entries(both)) {
  console.log(name, "|", hits(base, "invitations", "calls/routes.ts", make("invitations")), hits(head, "invitations", "calls/routes.ts", make("invitations")),
    "|", ...["calls/routes.ts", "staff/decide.ts", "auth/small-clean.ts"].map((f) => hits(head, "account_erasures", f, make("account_erasures"))));
}
const own = {
  "lock on another table": q("WITH v AS (SELECT 1 FROM invitations FOR UPDATE SKIP LOCKED) UPDATE account_erasures SET sign_in_hash = NULL"),
  "lock only in a block comment": q("UPDATE account_erasures SET sign_in_hash = NULL /* FOR UPDATE SKIP LOCKED */"),
  "comment inside a valid lock": q("WITH v AS (SELECT 1 FROM account_erasures FOR UPDATE /* x */ SKIP LOCKED) UPDATE account_erasures e SET sign_in_hash = NULL"),
  "second statement in one text": q("WITH v AS (SELECT 1 FROM account_erasures FOR UPDATE SKIP LOCKED) UPDATE account_erasures e SET x = NULL; UPDATE account_erasures SET x = NULL"),
};
for (const [name, code] of Object.entries(own)) console.log("small-clean.ts,", name, "|", hits(head, "account_erasures", "auth/small-clean.ts", code));
for (const [name, code] of Object.entries({
  "INSERT DO NOTHING": q("INSERT INTO account_erasures (account_id) VALUES ($1) ON CONFLICT DO NOTHING"),
  "upsert": q("INSERT INTO account_erasures (account_id) VALUES ($1) ON CONFLICT (account_id) DO UPDATE SET x = NULL"),
  "MERGE": q("MERGE INTO account_erasures e USING x ON true WHEN MATCHED THEN DELETE"),
})) console.log("codes.ts,", name, "|", hits(head, "account_erasures", "staff/codes.ts", code));
