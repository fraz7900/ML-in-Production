// T-029 S5a (rule S0-11): the report route is a pair request (design section 3): the pair keys A and P SHARED through the key function,
// then the transitional account KEY SHARE (shareAccountRows), and never an account-lock helper, an exclusive P or an account row
// lock of its own. Mutants of the real safety/routes.ts must each be rejected; the real sources pass.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const reportRules = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-11"));

function mutate(from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get("safety/routes.ts")!;
  const changed = original.replace(from, to);
  expect(changed, `safety/routes.ts must contain ${from}`).not.toBe(original);
  return new Map(sources).set("safety/routes.ts", changed);
}

const KEYS = 'await lockPairKeys(db, [me, target], "shared");';
const SHARE = "await shareAccountRows(db, [me, target]);";
const READ = "const accounts = await readAccounts(db, me, target);";

describe("S0-11: report route", () => {
  it("the real sources pass, and the judged route exists", () => {
    const sources = production();
    expect(sources.get("safety/routes.ts")).toContain('app.post("/v1/reports"');
    expect(reportRules(sources)).toEqual([]);
    expect(s0Violations(sources)).toEqual([]);
  });

  it("rejects the restored legacy helper (lockAccounts, the account FOR UPDATE helper)", () => {
    expect(reportRules(mutate(`${KEYS}\n      ${SHARE}\n      ${READ}`, "const accounts = await lockAccounts(db, me, target);"))).not.toEqual([]);
  });

  it("rejects a route that adds an account FOR UPDATE statement after the keys", () => {
    expect(reportRules(mutate(SHARE,
      'await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE \\"C\\" FOR UPDATE", [[me, target]]);'))).not.toEqual([]);
  });

  it("rejects a route without the pair keys", () => {
    expect(reportRules(mutate(`${KEYS}\n      `, ""))).not.toEqual([]);
  });

  it("rejects a route without the account key share", () => {
    expect(reportRules(mutate(`${SHARE}\n      `, ""))).not.toEqual([]);
  });

  it("rejects a route that takes P exclusive", () => {
    expect(reportRules(mutate(KEYS, KEYS.replace('"shared"', '"exclusive"')))).not.toEqual([]);
  });

  it("rejects the account key share before the pair keys", () => {
    expect(reportRules(mutate(`${KEYS}\n      ${SHARE}`, `${SHARE}\n      ${KEYS}`))).not.toEqual([]);
  });

  it("rejects a route that reads the accounts before the keys", () => {
    expect(reportRules(mutate(`${KEYS}\n      ${SHARE}\n      ${READ}`, `${READ}\n      ${KEYS}\n      ${SHARE}`))).not.toEqual([]);
  });

  // F-T-029-2361 (Opus round 2): a table-level LOCK on calls (any mode, with or without the TABLE keyword) is a call-table lock that no
  // row-lock clause shows. The report never locks the call table: reports.call_id references call_refs.
  it.each([
    ["LOCK TABLE calls IN ROW SHARE MODE", 'await db.query("LOCK TABLE calls IN ROW SHARE MODE");'],
    ["LOCK calls IN ACCESS SHARE MODE (no TABLE keyword)", 'await db.query("LOCK calls IN ACCESS SHARE MODE");'],
    ["LOCK TABLE ONLY calls IN SHARE MODE", 'await db.query("LOCK TABLE ONLY calls IN SHARE MODE");'],
    ["a multi-line LOCK TABLE", "await db.query(`\n        LOCK TABLE\n        calls IN ROW SHARE MODE`);"],
  ])("rejects %s after the share", (_name, statement) => {
    expect(reportRules(mutate(SHARE, `${SHARE}\n      ${statement}`))).not.toEqual([]);
  });
});
