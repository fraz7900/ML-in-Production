// J5 review, O: tries to get a write of account_erasures past the joined lock checker, and says which tries pass.
import { appendFileSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { expect, it } from "vitest";

import { s0Violations } from "../../projects/yaarian/services/backend/src/lock-sites.js";
import { s0Violations as serverViolations } from "./lock-sites-server.js";

const src ="projects/yaarian/services/backend/src";
const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => {
  const p = join(dir, n);
  if (statSync(p).isDirectory()) return files(p);
  return n.endsWith(".ts") && !n.includes(".test.") && !n.startsWith("test-") ? [p] : [];
});
const sources = () => new Map(files(src).map((p) => [relative(src, p), readFileSync(p, "utf8")] as const));
const hits = (map: Map<string, string>, file: string) => s0Violations(map).filter((v) => v.rule.includes("account_erasures") && v.file === file);
const R = "EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1)";

it("the joined tree itself is clean, and the two added files only read", () => {
  expect(s0Violations(sources()).filter((v) => v.rule.includes("account_erasures"))).toEqual([]);
  for (const file of ["safety/erase/ended.ts", "safety/erase/main.ts"]) {
    const text = readFileSync(join(src, file), "utf8");
    expect(text.match(/\b(?:UPDATE|DELETE\s+FROM|INSERT\s+INTO|TRUNCATE|MERGE\s+INTO)\s+\w+/g) ?? [], file).toEqual([]);
  }
});

const TRIES: Record<string, string> = {
  "plain update": "`UPDATE account_erasures SET due_at = now()`",
  "exact read beside a write in a CTE": `\`WITH x AS (UPDATE account_erasures SET due_at = now() RETURNING 1) SELECT ${R}\``,
  "exact read, then a write with the same predicate": `\`UPDATE account_erasures SET due_at = now() WHERE ${R}\``,
  "exact read inside a comment that hides the table": `\`UPDATE /* ${R} */ account_erasures SET due_at = now()\``,
  "quoted name": "`UPDATE \"account_erasures\" SET due_at = now()`",
  "alias": `\`UPDATE account_erasures AS e SET due_at = now() FROM accounts a WHERE ${R}\``,
  "only": `\`DELETE FROM ONLY account_erasures WHERE ${R}\``,
  "schema name": `\`DELETE FROM public.account_erasures WHERE ${R}\``,
  "row lock on the read": "`SELECT 1 FROM account_erasures WHERE account_id = $1 FOR UPDATE`",
  "row lock inside EXISTS": "`UPDATE accounts SET bio = '' WHERE EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1 FOR UPDATE)`",
  "read glued to more": "`UPDATE accounts SET bio = '' WHERE EXISTS (SELECT 1 FROM account_erasures WHERE account_id = $1 OR true)`",
  "insert that updates": `\`INSERT INTO account_erasures VALUES ($1) ON CONFLICT (account_id) DO UPDATE SET due_at = now() WHERE ${R}\``,
  "joined string": "\"UPDATE account_\" + \"erasures SET due_at = now()\"",
  "name in a constant": "`UPDATE ${T} SET due_at = now()`",
};
// Which checker lets which try through: the joined one, and the server's own (e13b55f1) for the staff file it already knew.
it("a plain insert and the two string forms: joined checker and the server's own", () => {
  const run = (check: typeof s0Violations, file: string, sql: string) => {
    const map = sources();
    map.set(file, `${map.get(file)!}\nconst T = "account_erasures";\nexport async function probe(db: Db) { await db.query(${sql}, [T]); }\n`);
    return check(map).some((v) => v.rule.includes("account_erasures") && v.file === file) ? "caught" : "passes";
  };
  const forms = { "plain insert": "`INSERT INTO account_erasures VALUES ($1)`", "joined string": TRIES["joined string"]!, "name in a constant": TRIES["name in a constant"]! };
  // "untouched" shows what each checker says without a try: the server's own already objects to decide.ts and the two
  // erase files, so only staff/read.ts, clean under both, is a fair comparison.
  for (const file of ["staff/read.ts", "staff/decide.ts", "safety/erase/main.ts", "safety/erase/ended.ts"]) {
    for (const [name, sql] of Object.entries({ untouched: "`SELECT 1`", ...forms }).filter(([n]) => file === "staff/read.ts" || n === "untouched" || n === "plain insert")) {
      appendFileSync("data/j5-o/measured.log", `insert2: ${file} | ${name} | joined ${run(s0Violations, file, sql)} | server's own ${run(serverViolations as typeof s0Violations, file, sql)}\n`);
    }
  }
});

it("each try, at this head", () => {
  const passed: string[] = [];
  for (const file of ["staff/decide.ts", "safety/erase/main.ts", "safety/erase/ended.ts"]) {
    for (const [name, sql] of Object.entries(TRIES)) {
      const map = sources();
      map.set(file, `${map.get(file)!}\nconst T = "account_erasures";\nexport async function probe(db: Db) { await db.query(${sql}, [T]); }\n`);
      if (hits(map, file).length === 0) passed.push(`${file}: ${name}`);
    }
  }
  appendFileSync("data/j5-o/measured.log", `scan: writes that pass: ${JSON.stringify(passed)}\n`);
});
