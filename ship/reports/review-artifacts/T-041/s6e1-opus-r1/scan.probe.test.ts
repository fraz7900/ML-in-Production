// Opus review of T-041 S6e1: why the lock scan is green, and what it would say of other forms of the same write. No database.
import { readdirSync, readFileSync } from "node:fs";

import { expect, it } from "vitest";

import { s0Violations, scanSource } from "@src/lock-sites.js";

const SRC = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/projects/yaarian/services/backend/src/";
const FILE = "talk/routes.ts";
const production = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const source = production.get(FILE)!;
const rules = (from: string, to: string) => {
  expect(source.split(from)).toHaveLength(2);
  return s0Violations(new Map(production).set(FILE, source.replace(from, () => to))).map(({ rule }) => rule.slice(0, 90));
};
const WRITE = "  const stored = await one(db, `UPDATE accounts";

it("says what the scan sees", () => {
  expect(s0Violations(production)).toEqual([]);
  const seen = scanSource(FILE, source).filter((site) => site.kind === "implicit-update");
  console.log("listed as:", JSON.stringify(seen));
  const forms = {
    "an explicit own-row lock before it (the first form, ca016a9f)":
      rules(WRITE, `  await one(db, "SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE", [me]);\n${WRITE}`),
    "the write moved in front of the talk keys of a create":
      rules("  await lockTalkKeys(db, ask.me, ask.to);",
        "  await db.query(\"UPDATE accounts SET practice_requests = true WHERE id = $1\", [ask.me]);\n  await lockTalkKeys(db, ask.me, ask.to);"),
    "somebody else's row written after the facts of a create":
      rules("  const facts = await readFacts(db, ask, config);",
        "  const facts = await readFacts(db, ask, config);\n  await db.query(\"UPDATE accounts SET practice_requests = true WHERE id = $1\", [ask.to]);"),
  };
  console.log(JSON.stringify(forms, null, 1));
});
