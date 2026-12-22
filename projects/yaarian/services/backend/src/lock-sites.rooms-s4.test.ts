// T-029 S4 (rule S0-10): the join check's prelock and the mint's probe in the lock-site scan. The join check takes the pair keys
// shared, the account key share, then the call row FOR UPDATE (lockCall's order and modes), and never an account FOR UPDATE or the
// lockAccounts helper; the mint's probe RPC textually precedes its lockCall. Mutants of the real sources must each be rejected.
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
const SHARE = "await shareAccountRows(db, [parties.caller, parties.callee]);";
const ROW = 'await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [locked.room_name]);';

describe("S0-10: join check prelock and mint probe", () => {
  it("the real sources pass, and both judged functions exist", () => {
    const sources = production();
    expect(sources.get("rooms/join-check.ts")).toContain("async function attempt(");
    expect(sources.get("rooms/routes.ts")).toContain('app.post("/v1/calls/:callId/token"');
    expect(roomRules(sources)).toEqual([]);
  });

  it("rejects the restored legacy prelock (lockAccounts, the account FOR UPDATE helper)", () => {
    expect(roomRules(mutate("rooms/join-check.ts", `${KEYS}\n    await limit();\n    ${SHARE}`,
      "await lockAccounts(db, parties.caller, parties.callee);"))).not.toEqual([]);
  });

  it("rejects a prelock with an account FOR UPDATE statement", () => {
    expect(roomRules(mutate("rooms/join-check.ts", SHARE,
      'await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) ORDER BY id COLLATE \\"C\\" FOR UPDATE", [[parties.caller, parties.callee]]);'))).not.toEqual([]);
  });

  it("rejects a prelock without the account key share", () => {
    expect(roomRules(mutate("rooms/join-check.ts", `${SHARE}\n    await limit();\n`, ""))).not.toEqual([]);
  });

  it("rejects a prelock that takes P exclusive", () => {
    expect(roomRules(mutate("rooms/join-check.ts", KEYS, KEYS.replace('"shared"', '"exclusive"')))).not.toEqual([]);
  });

  it("rejects a prelock that locks the call row before the account key share", () => {
    expect(roomRules(mutate("rooms/join-check.ts", `${SHARE}\n    await limit();\n    ${ROW}`, `${ROW}\n    await limit();\n    ${SHARE}`))).not.toEqual([]);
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
