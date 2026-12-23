// Reviewer probe, T-048 S4b (F-T-048-166): which spellings the scan refuses, and whether something allowed is refused.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const rules = (sources: Map<string, string>) => s0Violations(sources).map(({ rule, file }) => `${rule.slice(0, 48)} | ${file}`);
const code = (key: string, call = "pg_advisory_xact_lock") =>
  `export async function other(db: never) { await db.query(\`SELECT ${call}(${key})\`, [1]); }`;
const append = (file: string, text: string) => { const s = production(); return s.set(file, `${s.get(file)!}\n${text}`); };

it("prints the table", () => {
  expect(rules(production())).toEqual([]);
  const refuse = ["$1, $2", "$1, a.lock_seq", "a.lock_seq, b.lock_seq", "CAST($1 AS int), $2", "least($1, $2), 5", "(0), 0", "0 ::int, 0",
    "abs(least(greatest($1, (2)), 3)), 0", "f(g(h(i(1)))), 2", "${a}, ${b}", "${f(a, b)}, 0", "/* c */ 0, 0", "'0', '0'", "- 0, 0",
    "(SELECT lock_seq FROM accounts WHERE id = $1), 0"];
  const allow = ["786195022", "hashtext($1)", "hashtextextended($1, 0)", "($1)::bigint", "(least($1, $2))::bigint"];
  for (const key of refuse) console.log("should refuse", JSON.stringify(key), "->", JSON.stringify(rules(append("chat.ts", code(key)))));
  for (const key of allow) console.log("should allow ", JSON.stringify(key), "->", JSON.stringify(rules(append("chat.ts", code(key)))));
  console.log("quoted name ->", JSON.stringify(rules(append("chat.ts", code("$1, $2", '"pg_advisory_xact_lock"')))));
  console.log("shared ->", JSON.stringify(rules(append("chat.ts", code("0, $1", "pg_advisory_xact_lock_shared")))));
  // Inside the four helpers: another key than the helper's own.
  const inside = (from: string, to: string) => {
    const s = production();
    const text = s.get("db.ts")!;
    expect(text.split(from).length, from).toBe(2);
    return rules(s.set("db.ts", text.replace(from, () => to)));
  };
  console.log("status helper ($1, lock_seq) ->", JSON.stringify(inside("xact_lock(0, lock_seq)", "xact_lock($1::int, lock_seq)")));
  console.log("status helper ($1, $2) ->", JSON.stringify(inside("xact_lock(0, lock_seq)", "xact_lock($1, $2)")));
  console.log("notice helper ($1, $2) ->", JSON.stringify(inside("xact_lock(-$1::int, $2::int)", "xact_lock($1, $2)")));
  console.log("call helper ($1, $2) ->", JSON.stringify(inside('"SELECT pg_advisory_xact_lock($1::int, -$2::int)"', '"SELECT pg_advisory_xact_lock($1, $2)"')));
});
