// T-029 S5c (rules S0-9 and S5c-1): no account row lock in calls/**. lockCall and POST /v1/calls take none, directly or through a
// callee, in any mode, and no file under calls/ takes or names one anywhere (P-static). The pair keys and the call row carry all
// exclusion. Every mutant edits the real sources and must be rejected; the real sources pass.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const rulesOf = (sources: Map<string, string>, prefix: string) => s0Violations(sources).filter(({ rule }) => rule.startsWith(prefix));
const s09 = (sources: Map<string, string>) => rulesOf(sources, "S0-9");
const pStatic = (sources: Map<string, string>) => rulesOf(sources, "S5c-1");

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, to);
  expect(changed, `${file} must contain ${from}`).not.toBe(original);
  return new Map(sources).set(file, changed);
}
function append(file: string, code: string): Map<string, string> {
  const sources = production();
  return new Map(sources).set(file, `${sources.get(file)!}\n${code}`);
}

const POST_KEY = 'await lockCallKey(db, pair, "exclusive");';
const CALL_KEYS = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");';
const accounts = (mode: string) => `await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) FOR ${mode}", [pair]);`;
const LOCK_STATEMENTS: Record<string, string> = {
  "the account key share restored (shareAccountRows)": "await shareAccountRows(db, pair);",
  "lockAccounts (account FOR UPDATE)": "await lockAccounts(db, me, me);",
  "lockMembership (account key share)": "await lockMembership(db, me, me);",
  "a raw FOR KEY SHARE": accounts("KEY SHARE"),
  "a raw FOR SHARE": accounts("SHARE"),
  "a raw FOR NO KEY UPDATE": accounts("NO KEY UPDATE"),
  "a raw FOR UPDATE split over lines": accounts("\n UPDATE"),
  "a join that locks OF the account alias":
    'await db.query("SELECT 1 FROM calls c JOIN accounts a ON a.id = c.caller WHERE c.id = $1 FOR KEY SHARE OF a", [me]);',
  "an UPDATE of accounts (an implicit row lock)": 'await db.query("UPDATE accounts SET receive_calls = receive_calls WHERE id = $1", [me]);',
  "a table lock on accounts": 'await db.query("LOCK TABLE accounts IN SHARE MODE");',
  "a quoted accounts name": 'await db.query(\'SELECT 1 FROM "accounts" WHERE id = $1 FOR KEY SHARE\', [me]);',
};
// A lock reached only through a callee of the route or of lockCall.
const HELPER = `export async function touchAccounts(db: PoolClient, id: string) {
  await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE", [id]);
}`;

describe("S0-9: POST /v1/calls and lockCall take no account row lock", () => {
  it("the real sources pass, and the judged route and function exist", () => {
    const sources = production();
    expect(sources.get("calls/routes.ts")).toContain('app.post("/v1/calls"');
    expect(sources.get("calls/routes.ts")).toContain("export async function lockCall(");
    expect(s09(sources)).toEqual([]);
    expect(pStatic(sources)).toEqual([]);
  });

  it.each(Object.entries(LOCK_STATEMENTS))("rejects POST with %s", (_name, statement) => {
    expect(s09(mutate("calls/routes.ts", POST_KEY, `${POST_KEY}\n      ${statement}`))).not.toEqual([]);
  });

  it.each(Object.entries(LOCK_STATEMENTS))("rejects lockCall with %s", (_name, statement) => {
    expect(s09(mutate("calls/routes.ts", CALL_KEYS, `${CALL_KEYS}\n  ${statement}`))).not.toEqual([]);
  });

  it("rejects POST reaching an account lock through a callee", () => {
    const sources = mutate("calls/routes.ts", POST_KEY, `${POST_KEY}\n      await touchAccounts(db, me);`);
    sources.set("db.ts", `${sources.get("db.ts")!}\n${HELPER}`);
    expect(s09(sources)).not.toEqual([]);
  });

  it("rejects lockCall reaching an account lock through a callee", () => {
    const sources = mutate("calls/routes.ts", CALL_KEYS, `${CALL_KEYS}\n  await touchAccounts(db, initial.caller);`);
    sources.set("db.ts", `${sources.get("db.ts")!}\n${HELPER}`);
    expect(s09(sources)).not.toEqual([]);
  });
});

describe("S5c-1 (P-static): no account row lock anywhere in calls/**", () => {
  const files = ["calls/routes.ts", "calls/terminal.ts", "calls/accept-session.ts"];

  it.each(files)("rejects a new function with an account row lock in %s", (file) => {
    expect(pStatic(append(file, HELPER))).not.toEqual([]);
  });

  it.each(files)("rejects a module-level statement that locks accounts in %s", (file) => {
    const sources = production();
    const top = `const LOCK_SQL = "SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE";\n${sources.get(file)!}`;
    expect(pStatic(new Map(sources).set(file, top))).not.toEqual([]);
  });

  it("rejects an aliased import of an account-lock helper", () => {
    const top = 'import { shareAccountRows as holdRows } from "../db.js";\nexport const hold = (db: never) => holdRows(db, []);';
    expect(pStatic(append("calls/terminal.ts", top))).not.toEqual([]);
  });

  it("rejects a lock reached through a callee outside calls/**", () => {
    const sources = append("calls/terminal.ts", "export const hold = async (db: PoolClient) => { await touchAccounts(db, \"a\"); };");
    sources.set("db.ts", `${sources.get("db.ts")!}\n${HELPER}`);
    expect(pStatic(sources)).not.toEqual([]);
  });

  it("does not reject a lock on calls or a plain read of accounts", () => {
    const sources = append("calls/terminal.ts", `export async function readBoth(db: PoolClient, id: string) {
  await db.query("SELECT status FROM accounts WHERE id = $1", [id]);
  return db.query("SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]);
}`);
    expect(pStatic(sources)).toEqual([]);
  });
});
