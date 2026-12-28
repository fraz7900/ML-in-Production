// T-029 S5b (rule S5b-1, P-static): nothing under consent/** takes an account row FOR UPDATE, directly or through any callee. The
// legacy consent routes (GET, confirm, the delivery authorizations and the warm-up sweep) take the pair keys of their class instead
// of lockAccounts / activeFriendship. Mutants of the real sources must each be rejected.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const consentRules = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5b-1"));

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, to);
  expect(changed, `${file} must contain ${from}`).not.toBe(original);
  return new Map(sources).set(file, changed);
}

const GET_CHECK = "const friendship = await keyedActiveFriendship(db, id, me);\n      await warmUp";
const SWEEP_KEYS = 'await lockPairKeys(db, [row.account_a, row.account_b], "shared");';

describe("S5b-1: consent/** takes no account row lock", () => {
  it("the real sources pass, and no consent file names a legacy account-lock helper", () => {
    const sources = production();
    expect(consentRules(sources)).toEqual([]);
    for (const [file, source] of sources) {
      if (!file.startsWith("consent/")) continue;
      expect(source, file).not.toMatch(/\b(?:lockAccounts|lockFriendship|lockActiveFriendship|activeFriendship)\s*\(/);
    }
  });

  it("rejects the restored activeFriendship in the legacy GET", () => {
    expect(consentRules(mutate("consent/routes.ts", GET_CHECK, "const friendship = await activeFriendship(db, id, me);\n      await warmUp"))).not.toEqual([]);
  });

  it("rejects the restored lockAccounts in the warm-up sweep", () => {
    expect(consentRules(mutate("consent/routes.ts", SWEEP_KEYS, "await lockAccounts(db, row.account_a, row.account_b);"))).not.toEqual([]);
  });

  it("rejects an account FOR UPDATE statement anywhere in consent/**", () => {
    expect(consentRules(mutate("consent/routes.ts", SWEEP_KEYS,
      'await db.query("SELECT 1 FROM accounts WHERE id = ANY($1) FOR UPDATE", [[row.account_a, row.account_b]]);'))).not.toEqual([]);
  });

  it("rejects an account FOR UPDATE through a join, with the alias lock clause", () => {
    expect(consentRules(mutate("consent/routes.ts", SWEEP_KEYS,
      'await db.query("SELECT 1 FROM friendships f JOIN accounts a ON a.id = f.account_a WHERE f.id = $1 FOR UPDATE OF a", [row.id]);'))).not.toEqual([]);
  });

  it("rejects a callee that takes the helper (confirmOffer in consent/confirmation.ts)", () => {
    expect(consentRules(mutate("consent/confirmation.ts", "const side = viewerSide(current, viewer);",
      "await lockAccounts(db, friendship.account_a, friendship.account_b);\n  const side = viewerSide(current, viewer);"))).not.toEqual([]);
  });

  it("rejects a callee outside consent/** that reaches an account FOR UPDATE (friends.ts helper called from a route)", () => {
    expect(consentRules(mutate("consent/routes.ts", GET_CHECK, "const friendship = (await lockFriendship(db, id, me)).friendship;\n      await warmUp"))).not.toEqual([]);
  });

  it.each([
    ["shareAccountRows", "await shareAccountRows(db, [row.account_a, row.account_b]);"],
    ["an account FOR SHARE", 'await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR SHARE", [row.account_a]);'],
    ["an account FOR KEY SHARE", 'await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE", [row.account_a]);'],
    ["LOCK TABLE accounts", 'await db.query("LOCK TABLE accounts IN EXCLUSIVE MODE");'],
  ])("rejects %s under consent/**", (_name, statement) => {
    expect(consentRules(mutate("consent/routes.ts", SWEEP_KEYS, statement))).not.toEqual([]);
  });

  it("rejects the helper inside an inline authorizer of a deliver() callback", () => {
    expect(consentRules(mutate("consent/routes.ts", 'delivery.event([recipient], { type: "consent.updated", state }, authorize, offer)',
      'delivery.event([recipient], { type: "consent.updated", state }, async (db) => { await activeFriendship(db, friendship.id, account); return true; }, offer)')))
      .not.toEqual([]);
  });

  it("accepts the own-row FOR NO KEY UPDATE of the settings PUT and the key-share FK checks", () => {
    const text = production().get("consent/routes.ts")!;
    expect(text).toContain("FOR NO KEY UPDATE");
    expect(consentRules(production())).toEqual([]);
  });
});
