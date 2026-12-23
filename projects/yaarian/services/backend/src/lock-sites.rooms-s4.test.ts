// T-029 S4, S5d-1 (rules S0-10 and S5d-1): the join check's prelock and the mint's probe in the lock-site scan. The join check takes
// the pair keys shared, then the call row FOR UPDATE (lockCall's order and modes), and takes no account row lock of any mode and no
// account-lock helper; no file under rooms/ takes or names one (P-static); the mint's probe RPC textually precedes its lockCall.
// Mutants of the real sources must each be rejected.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const roomRules = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-10"));

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, to);
  expect(changed, `${file} must contain ${from}`).not.toBe(original);
  return new Map(sources).set(file, changed);
}

const KEYS = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';
const PAIR = "[parties.caller, parties.callee]";
const accounts = (mode: string) => `await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) FOR ${mode}", [${PAIR}]);`;
// Every way the prelock could lock an account row again, each added after the pair keys (S5d-1).
const ACCOUNT_LOCKS: Record<string, string> = {
  "the account key share restored (shareAccountRows)": `await shareAccountRows(db, ${PAIR});`,
  "lockAccounts (account FOR UPDATE)": "await lockAccounts(db, parties.caller, parties.callee);",
  "lockMembership (account key share)": "await lockMembership(db, parties.caller, parties.callee);",
  "a raw FOR UPDATE": accounts("UPDATE"),
  "a raw FOR UPDATE split over lines": accounts("\n UPDATE"),
  "a FOR UPDATE split over two string literals (F-T-029-2561)": 'await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR UPDATE", [parties.caller]);',
  "a FOR NO KEY UPDATE split over two string literals (F-T-029-2561)": 'await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR NO KEY UPDATE", [parties.caller]);',
  "a raw FOR NO KEY UPDATE": accounts("NO KEY UPDATE"),
  "a raw FOR SHARE": accounts("SHARE"),
  "a raw FOR KEY SHARE": accounts("KEY SHARE"),
  "a join that locks OF the account alias":
    'await db.query("SELECT 1 FROM calls c JOIN accounts a ON a.id = c.caller WHERE c.id = $1 FOR KEY SHARE OF a", [locked.room_name]);',
  "an UPDATE of accounts (an implicit row lock)": 'await db.query("UPDATE accounts SET receive_calls = receive_calls WHERE id = $1", [parties.caller]);',
  "a table lock on accounts": 'await db.query("LOCK TABLE accounts IN SHARE MODE");',
};
// A lock reached only through a callee outside rooms/**.
const HELPER = `export async function touchAccounts(db: PoolClient, id: string) {
  await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE", [id]);
}`;
const pStatic = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5d-1"));
function append(file: string, code: string): Map<string, string> {
  const sources = production();
  return new Map(sources).set(file, `${sources.get(file)!}\n${code}`);
}
const ROW = 'await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [locked.room_name]);';

describe("S0-10: join check prelock and mint probe", () => {
  it("the real sources pass, and both judged functions exist", () => {
    const sources = production();
    expect(sources.get("rooms/join-check.ts")).toContain("async function attempt(");
    expect(sources.get("rooms/routes.ts")).toContain('app.post("/v1/calls/:callId/token"');
    expect(roomRules(sources)).toEqual([]);
  });

  it("rejects the restored legacy prelock (lockAccounts in place of the pair keys)", () => {
    expect(roomRules(mutate("rooms/join-check.ts", KEYS, "await lockAccounts(db, parties.caller, parties.callee);"))).not.toEqual([]);
  });

  it.each(Object.entries(ACCOUNT_LOCKS))("rejects a prelock with %s", (_name, statement) => {
    expect(roomRules(mutate("rooms/join-check.ts", KEYS, `${KEYS}\n    ${statement}`))).not.toEqual([]);
  });

  it("rejects a prelock reaching an account lock through a callee", () => {
    const sources = mutate("rooms/join-check.ts", KEYS, `${KEYS}\n    await touchAccounts(db, parties.caller);`);
    sources.set("db.ts", `${sources.get("db.ts")!}\n${HELPER}`);
    expect(roomRules(sources)).not.toEqual([]);
  });

  it("rejects a prelock without the pair keys", () => {
    expect(roomRules(mutate("rooms/join-check.ts", KEYS, ""))).not.toEqual([]);
  });

  it("rejects a prelock without the call row lock", () => {
    expect(roomRules(mutate("rooms/join-check.ts", ROW, ""))).not.toEqual([]);
  });

  it("rejects a prelock that takes P exclusive", () => {
    expect(roomRules(mutate("rooms/join-check.ts", KEYS, KEYS.replace('"shared"', '"exclusive"')))).not.toEqual([]);
  });

  it("rejects a prelock that locks the call row before the pair keys", () => {
    expect(roomRules(mutate("rooms/join-check.ts", `${KEYS}\n    await limit();\n    ${ROW}`, `${ROW}\n    await limit();\n    ${KEYS}`))).not.toEqual([]);
  });

  it("rejects a mint whose probe runs after lockCall (an RPC under the locks)", () => {
    const sources = production();
    const original = sources.get("rooms/routes.ts")!;
    const probe = "await services.media.probe(id).catch(() => undefined)";
    const moved = original.replace(probe, "undefined").replace("const { call, accounts, friendship, now } = await lockCall(db, id, me);",
      "const { call, accounts, friendship, now } = await lockCall(db, id, me);\n      await services.media.probe(id);");
    expect(moved).not.toBe(original);
    expect(roomRules(new Map(sources).set("rooms/routes.ts", moved))).not.toEqual([]);
  });

  // F-T-029-1823: the scan judged only the first probe. A second probe kept under the call lock (the pre-lock probe stays) is a violation.
  it("rejects a second probe inside the locked callback while the pre-lock probe stays", () => {
    const lock = "const { call, accounts, friendship, now } = await lockCall(db, id, me);";
    expect(roomRules(mutate("rooms/routes.ts", lock, `${lock}\n      await services.media.probe(id);`))).not.toEqual([]);
  });

  it("rejects a second probe with another argument and a catch", () => {
    const lock = "const { call, accounts, friendship, now } = await lockCall(db, id, me);";
    expect(roomRules(mutate("rooms/routes.ts", lock, `${lock}\n      await services.media.probe(call.id).catch(() => undefined);`))).not.toEqual([]);
  });
});

describe("S5d-1 (P-static): no account row lock anywhere in rooms/**", () => {
  const files = ["rooms/join-check.ts", "rooms/routes.ts", "rooms/media.ts", "rooms/mint-precheck.ts", "rooms/sweep.ts", "rooms/webhook.ts"];

  it("the real sources pass", () => {
    expect(pStatic(production())).toEqual([]);
  });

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
    expect(pStatic(append("rooms/sweep.ts", top))).not.toEqual([]);
  });

  it("rejects merely naming an account-lock helper passed as a value (F-T-029-2563)", () => {
    const mutated = mutate("rooms/join-check.ts", KEYS, `${KEYS}\n    await [db].map(shareAccountRows as never)[0];`);
    expect(pStatic(mutated)).not.toEqual([]);
  });

  it("rejects a lock reached through a callee outside rooms/**", () => {
    const sources = append("rooms/sweep.ts", "export const hold = async (db: PoolClient) => { await touchAccounts(db, \"a\"); };");
    sources.set("db.ts", `${sources.get("db.ts")!}\n${HELPER}`);
    expect(pStatic(sources)).not.toEqual([]);
  });

  it("does not reject a lock on calls or a plain read of accounts", () => {
    const sources = append("rooms/sweep.ts", `export async function readBoth(db: PoolClient, id: string) {
  await db.query("SELECT status FROM accounts WHERE id = $1", [id]);
  return db.query("SELECT * FROM calls WHERE id = $1 FOR UPDATE", [id]);
}`);
    expect(pStatic(sources)).toEqual([]);
  });
});
