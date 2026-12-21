// T-029 S2a: the own-row class in the lock-site scan (S0-1). The call-settings write takes A(own) shared and then its OWN account
// row FOR NO KEY UPDATE (not FOR UPDATE), so a friend's key share on it never delays the write. FOR UPDATE stays reserved to
// lockAccounts, and an account lock of either mode before the keys is a violation.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const KEYS = 'await lockPairKeys(db, [me], "shared");';
const OWN_ROW = 'SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE';

describe("own-row class in the lock-site scan (S0-1)", () => {
  const mutated = (change: (text: string) => string) => {
    const sources = production();
    const original = sources.get("consent/routes.ts")!;
    expect(change(original)).not.toBe(original);
    return new Map(sources).set("consent/routes.ts", change(original));
  };

  it("accepts the real sources", () => {
    expect(production().get("consent/routes.ts")).toContain(OWN_ROW);
    expect(s0Violations(production())).toEqual([]);
  });

  it.each<[string, (text: string) => string]>([
    ["the own row taken FOR UPDATE", (text) => text.replace(OWN_ROW, "SELECT status FROM accounts WHERE id = $1 FOR UPDATE")],
    ["the own row locked before the keys", (text) => text.replace(KEYS, "")],
  ])("rejects %s", (_name, change) => {
    expect(s0Violations(mutated(change)).map(({ rule }) => rule.slice(0, 4))).toContain("S0-1");
  });
});
