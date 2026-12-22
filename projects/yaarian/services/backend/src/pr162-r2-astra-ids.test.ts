// Run in services/backend/src with Vitest.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const src = fileURLToPath(new URL(".", import.meta.url));
it.each(["lockPairKeys", "shareAccountRows"])("S0-11 requires the target in %s", helper => {
  const sources = new Map(readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter(entry => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
    .map(entry => [entry, readFileSync(src + entry, "utf8")] as const));
  const file = "safety/routes.ts";
  const original = sources.get(file)!;
  const changed = original.replace("const target = body.targetAccountId;", "const target = body.targetAccountId; const reporter = me;")
    .replace(helper + "(db, [me, target]", helper + "(db, [me, reporter]");
  expect(changed).not.toBe(original);
  sources.set(file, changed);
  expect(s0Violations(sources).map(v => v.rule)).toContainEqual(expect.stringMatching(/^S0-11/));
});
