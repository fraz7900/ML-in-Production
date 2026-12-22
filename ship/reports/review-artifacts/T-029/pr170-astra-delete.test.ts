// Copy into services/backend/src and run this file alone. No SQL is executed.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const src = fileURLToPath(new URL(".", import.meta.url));
const original = new Map(readdirSync(src, { recursive: true, encoding: "utf8" })
  .filter(f => f.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f))
  .map(f => [f, readFileSync(src + f, "utf8")] as const));
const file = "calls/routes.ts";
const anchor = 'await lockCallKey(db, pair, "exclusive");';
it.each(["UPDATE accounts SET profile_set = false WHERE id = $1", "DELETE FROM accounts WHERE id = $1",
  "DELETE FROM ONLY accounts WHERE id = $1"])("S5c detects an implicit row lock in POST via %s", sql => {
  const before = original.get(file)!;
  expect(before).toContain(anchor);
  const changed = new Map(original).set(file, before.replace(anchor, () => anchor + '\n      await db.query("' + sql + '", [me]);'));
  const rules = s0Violations(changed).filter(v => v.file === file).map(v => v.rule.split(" ")[0]);
  expect(rules).toEqual(expect.arrayContaining(["S0-9", "S5c-1"]));
});
