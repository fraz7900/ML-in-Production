// Fresh Opus, round 1 of T-052 E2b: which of the lines of forge.ts does the lock scan name?
import { readFileSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { keyCastViolations } from "@src/lock-sites.js";

it("names the casts of forge.ts", () => {
  const source = readFileSync(new URL("forge.ts", import.meta.url), "utf8");
  const extra = ["/* why */ take(made as AccountKey);", "* 2 + take(made as AccountKey)", "take(made as /* x */ AccountKey);", "const s = 'as AccountKey';"].join("\n");
  const found = [...keyCastViolations(new Map([["auth/forge.ts", source]])), ...keyCastViolations(new Map([["auth/extra.ts", extra]]))];
  writeFileSync(new URL("scan-results.txt", import.meta.url), `${found.map((one) => `${one.file}:${one.line} ${one.text}`).join("\n")}\n`);
  expect(found.length).toBeGreaterThan(0);
});
