// T-053 K1: a report's row is locked in staff/store.ts only, and that file takes nothing besides it and its log line.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const staffRules = (file: string, added: string) => {
  const sources = production();
  return s0Violations(sources.set(file, `${sources.get(file)!}\n${added}`)).filter(({ rule }) => rule.startsWith("T-053"));
};
const inFunction = (body: string) => `export async function extra(db: PoolClient) { ${body} }`;

describe("T-053: the staff store's locks", () => {
  it("passes the real sources, and the file it judges locks a report", () => {
    const sources = production();
    expect(sources.get("staff/store.ts")).toContain("FROM reports WHERE id = $1 FOR NO KEY UPDATE");
    expect(s0Violations(sources)).toEqual([]);
  });

  it.each([
    'await db.query("SELECT 1 FROM reports WHERE id = $1 FOR UPDATE", [1]);',
    'await db.query("SELECT 1 FROM reports r JOIN accounts a ON a.id = r.target FOR SHARE OF r");',
    'await db.query("LOCK TABLE reports");',
    'await db.query("LOCK TABLE calls, reports");',
  ])("refuses a report lock elsewhere: %s", (body) => {
    expect(staffRules("safety/routes.ts", inFunction(body))).not.toEqual([]);
  });

  it.each([
    'await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [1]);',
    'await db.query("SELECT pg_advisory_xact_lock($1)", [1]);',
    'await lockPairKeys(db, ["a"], "shared");',
  ])("refuses another lock in the decisions (T-053 K2) and in the deletion (T-052 E4): %s", (body) => {
    expect(staffRules("staff/decide.ts", inFunction(body))).not.toEqual([]);
    const sources = production();
    const file = "auth/delete-account.ts";
    expect(s0Violations(sources.set(file, `${sources.get(file)!}\n${inFunction(body)}`))
      .map(({ rule }) => rule)).toContain(`T-052 ${file} takes a lock besides the account key`);
  });

  it.each([
    'await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE", [1]);',
    'await db.query("UPDATE accounts SET status = status");',
    'await db.query("SELECT pg_advisory_xact_lock($1)", [1]);',
    'await lockPairKeys(db, ["a"], "shared");',
    // F-T-053-214.
    'await db.query("TRUNCATE reports CASCADE");',
    'await db.query("ALTER TABLE staff_log DISABLE TRIGGER ALL");',
    'await db.query("UPDATE reports SET preserved = false");',
    'await preserveReport(db, "x");',
    // F-T-053-226: what round 1's scan refused.
    'await db.query("UPDATE reports SET note = pg_advisory_xact_lock(1)::text WHERE id = $1");',
    'await db.query("/* k */ SELECT pg_advisory_xact_lock($1)", [1]);',
    'await db.query("/* x */ UPDATE accounts SET status = status");',
    'await db.query("UPDATE reports SET note = a.handle FROM accounts a WHERE id = $1");',
    // F-T-053-229: nothing may follow a permitted statement.
    'await db.query("INSERT INTO staff_log (staff) VALUES ($1) ON CONFLICT DO NOTHING");',
  ])("refuses another lock in the store: %s", (body) => {
    expect(staffRules("staff/store.ts", inFunction(body))).not.toEqual([]);
  });
});
