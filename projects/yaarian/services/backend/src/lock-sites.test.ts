import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { FENCE_LANDED } from "./pair-lock-harness.js";
import { s0Violations, scanSource, type LockSite } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));

function productionSources(): Map<string, string> {
  const sources = new Map<string, string>();
  for (const entry of readdirSync(SRC, { recursive: true, encoding: "utf8" })) {
    if (!entry.endsWith(".ts") || /\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry)) continue;
    sources.set(entry, readFileSync(`${SRC}${entry}`, "utf8"));
  }
  return sources;
}

describe("T-029 S0a static lock-site scan (P-static)", () => {
  it("[scanner] finds explicit locks, advisory forms, helper calls and implicit shared-row updates", () => {
    const sites = scanSource("x.ts", [
      "// FOR UPDATE in a comment is ignored",
      "export async function lockAccounts(db) {",
      'await db.query("SELECT 1 FROM accounts FOR NO KEY UPDATE")',
      "await db.query(`UPDATE friendships SET warmed_up_at = now()`)",
      'await db.query("SELECT pg_advisory_lock(1), pg_advisory_xact_lock_shared(0, 2)")',
      "await lockAccounts(db, a, b)",
    ].join("\n"));
    expect(sites.map((site) => [site.line, site.kind])).toEqual([
      [3, "row-lock"], [4, "implicit-update"], [5, "advisory-session"], [5, "advisory-xact"], [6, "helper-call"],
    ]);
  });

  it("reports the S0 rules against the backend sources (enforced once the fence lands)", () => {
    // Arrange
    const sources = productionSources();
    const sites: LockSite[] = [...sources].flatMap(([file, source]) => scanSource(file, source));
    // Act
    const violations = s0Violations(sites, sources);
    // Assert: the scan is meaningful on every head; S0b sets YAARIAN_T029_S0_FENCE=1 and makes the list empty.
    expect(sites.some((site) => site.file === "db.ts" && site.kind === "row-lock")).toBe(true);
    expect(sites.some((site) => site.file === "rooms/media.ts" && site.kind === "advisory-session")).toBe(true);
    const lines = violations.map(({ rule, site }) => `${rule}: ${site.file}:${site.line}`);
    const inventory = sites.map((site) => `${site.file}:${site.line} ${site.kind} ${site.text}`);
    process.stdout.write(`\n[T-029 S0 scan] ${sites.length} lock sites, ${lines.length} S0 violations (` +
      `${FENCE_LANDED ? "enforced" : "report only"})\n${lines.join("\n")}\n` +
      `${process.env.YAARIAN_LOCK_SCAN_REPORT === "1" ? `${inventory.join("\n")}\n` : ""}`);
    if (FENCE_LANDED) expect(lines).toEqual([]);
  });
});
