import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";
const read = (path:string) => readFileSync(new URL(path, import.meta.url), "utf8");

it.each([
  ["second account lock is FOR UPDATE", 'await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [me]);'],
  ["unkeyed rows", 'await db.query("SELECT 1 FROM accounts WHERE id <> $1 FOR NO KEY UPDATE", [me]);'],
  ["key only in a comment", ""],
])("S0-1 rejects %s", (_, extra) => {
  const source = read("consent/routes.ts");
  const mutated = extra ? source.replace("if (own?.status", extra + "\n      if (own?.status")
    : source.replace("await lockPairKeys(db, [me]", "// await lockPairKeys(db, [me]");
  expect(mutated).not.toBe(source);
  const results = s0Violations(new Map([["db.ts", read("db.ts")], ["consent/routes.ts", mutated]]));
  expect(results.some(v=>v.rule.startsWith("S0-1"))).toBe(true);
});
