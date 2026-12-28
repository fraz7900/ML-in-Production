// T-029 S3a (rule S0-9): the call mutation and read classes of docs/lock-coupling-design.md section 3 in the lock-site scan.
// lockCall takes the pair keys through lockPairKeys (A S, P S) and then the call row FOR UPDATE: no account row lock of any mode
// (T-029 S5c; the POST and calls/** cases are in lock-sites.calls-s5c.test.ts). GET call is a projection (readCall) with no key, helper or row lock. The terminal path (lockTerminalCall) takes
// only the call row, with no key. The join check keeps its own prelock and re-enters the keys it holds (pair-lock-deadlock.test.ts).
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const callRules = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-9"));

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, to);
  expect(changed, `${file} must contain ${from}`).not.toBe(original);
  return new Map(sources).set(file, changed);
}

// lockCall's call-row statement (F-T-029-1642: a live predicate rides on the same FOR UPDATE statement).
const CALL_ROW = `const call = await one<CallRow>(db,
    "SELECT * FROM calls WHERE id = $1 AND (NOT $2::boolean OR state IN ('ringing','accepted')) FOR UPDATE", [id, live]);`;

const TERMINAL = `import type { PoolClient } from "pg";
export async function lockTerminalCall(db: PoolClient, id: string) {
  await lockPairKeys(db, [id], "shared");
  return db.query("SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]);
}`;

describe("S0-9: call mutation, read and terminal classes", () => {
  it("the real sources pass, and every function the rule judges exists", () => {
    const sources = production();
    expect(sources.get("calls/routes.ts")).toContain("export async function lockCall(");
    expect(sources.get("calls/routes.ts")).toContain("export async function readCall(");
    expect(sources.get("calls/terminal.ts")).toContain("export async function lockTerminalCall(");
    expect(callRules(sources)).toEqual([]);
  });

  it("rejects a lockCall that takes the pair through lockAccounts (the account FOR UPDATE helper)", () => {
    expect(callRules(mutate("calls/routes.ts", 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");',
      "await lockAccounts(db, initial.caller, initial.callee);"))).not.toEqual([]);
  });

  it("rejects a lockCall that takes no pair keys", () => {
    expect(callRules(mutate("calls/routes.ts", 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");', ""))).not.toEqual([]);
  });

  it("rejects a lockCall with an account FOR UPDATE (S0-1 judges it)", () => {
    const sources = mutate("calls/routes.ts", 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");',
      'await lockPairKeys(db, [initial.caller, initial.callee], "shared");\n  await db.query("SELECT * FROM accounts WHERE id = ANY($1) FOR UPDATE", [[initial.caller]]);');
    expect(s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-1"))).not.toEqual([]);
  });

  // F-T-029-1662: the keys are shared (an exclusive P would couple every pair path to a mint's RPC) and come before the call row.
  it("rejects a lockCall that takes P exclusive", () => {
    expect(callRules(mutate("calls/routes.ts", 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");',
      'await lockPairKeys(db, [initial.caller, initial.callee], "exclusive");'))).not.toEqual([]);
  });

  it("rejects a lockCall that locks the call row before the keys", () => {
    const keys = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");';
    const row = CALL_ROW;
    expect(callRules(mutate("calls/routes.ts", `${keys}\n  ${row}`, `${row}\n  ${keys}`))).not.toEqual([]);
  });

  // T-029 S5c (D-155 item 2, the expectations are reversed on purpose): no route takes an account FOR UPDATE, so the D-215 account
  // key share is gone and a lockCall that takes it again, before or after the call row, is rejected.
  it("rejects a lockCall with the account key share restored (S5c)", () => {
    const keys = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");';
    expect(callRules(mutate("calls/routes.ts", keys, `${keys}\n  await shareAccountRows(db, [initial.caller, initial.callee]);`))).not.toEqual([]);
  });

  it("rejects a lockCall with the account key share restored after the call row (S5c)", () => {
    const row = CALL_ROW;
    expect(callRules(mutate("calls/routes.ts", row, `${row}\n  await shareAccountRows(db, [initial.caller, initial.callee]);`))).not.toEqual([]);
  });

  it("rejects GET call taking lockCall", () => {
    expect(callRules(mutate("calls/routes.ts", "await readCall(pool, id, session.accountId", "await lockCall(pool, id, session.accountId"))).not.toEqual([]);
  });

  it("rejects a projection with a row lock", () => {
    expect(callRules(mutate("calls/routes.ts", "FROM calls c WHERE c.id = $1", "FROM calls c WHERE c.id = $1 FOR UPDATE"))).not.toEqual([]);
  });

  it("rejects a terminal path that takes a key", () => {
    expect(callRules(new Map(production()).set("calls/terminal.ts", TERMINAL))).not.toEqual([]);
  });

  // F-T-029-1701 and 1722: an absent or whitespace-modified call-row FOR UPDATE must not slip past the order check.
  it("rejects a lockCall with no call-row FOR UPDATE at all", () => {
    expect(callRules(mutate("calls/routes.ts", " OR state IN ('ringing','accepted')) FOR UPDATE\"", " OR state IN ('ringing','accepted'))\""))).not.toEqual([]);
  });

  it("rejects a call-row FOR UPDATE written with other whitespace before the keys", () => {
    const keys = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");';
    const row = CALL_ROW.replace("FOR UPDATE", "FOR\n      UPDATE");
    expect(callRules(mutate("calls/routes.ts", `${keys}\n  ${CALL_ROW}`, `${row}\n  ${keys}`))).not.toEqual([]);
  });
});
