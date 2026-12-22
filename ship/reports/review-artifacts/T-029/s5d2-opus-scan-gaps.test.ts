// F-T-029-2601, 2603 and 2604 repros (static, no database). Copy to services/backend/src/ and run. Red at eec662b.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const violations = (file: string, code: string) => {
  const sources = new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
    .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
    .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
  return s0Violations(sources.set(file, `${sources.get(file)!}\n${code}\n`));
};
const query = (sql: string) => `export const bad = (db: never) => db.query(${JSON.stringify(sql)});`;

describe("F-T-029-2601: looser than the parent (1790312 rejects both)", () => {
  it.each(["calls/routes.ts", "rooms/sweep.ts"])("rejects a CTE UPDATE accounts in %s", (file) => {
    expect(violations(file, query("WITH u AS (UPDATE accounts SET status = 'banned' WHERE id = $1 RETURNING id) SELECT id FROM u"))).not.toEqual([]);
  });
});

describe("F-T-029-2603: locks the backend-wide rule names but does not see", () => {
  it.each([
    ["CTE DELETE", "WITH d AS (DELETE FROM accounts WHERE id = $1 RETURNING id) SELECT id FROM d"],
    ["CTE upsert", "WITH d AS (INSERT INTO accounts (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET status = 'active' RETURNING id) SELECT id FROM d"],
    ["comma join inside a CTE", "WITH d AS (SELECT 1 FROM calls c, accounts a WHERE a.id = c.caller FOR UPDATE) SELECT 1 FROM d"],
    ["comma after JOIN ... ON", "SELECT 1 FROM calls c JOIN friendships f ON f.id = c.friendship_id, accounts a WHERE a.id = c.caller FOR UPDATE"],
  ])("rejects %s", (_name, sql) => {
    expect(violations("chat.ts", query(sql))).not.toEqual([]);
  });
});

it("F-T-029-2604: accepts an error message that says 'lock ... accounts'", () => {
  expect(violations("chat.ts", 'export const refuse = () => { throw new Error("could not lock both accounts"); };')).toEqual([]);
});
