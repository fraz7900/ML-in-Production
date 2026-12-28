// T-052 S6c (F-T-052-1361): the key of the erasing call step is named in one step only, and is the pair's exclusive key.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const eraseRules = (sources: Map<string, string>) =>
  s0Violations(sources).filter(({ rule }) => rule.startsWith("T-052 lockErasePair")).map(({ file }) => file);
const route = (body: string) => `import { lockErasePair, lockPairKeys } from "../db.js";
export function register(app, pool) {
  app.post("/v1/planted", async (request) => {
    await transact(pool, async (db) => { ${body} });
  });
}`;
const changed = (file: string, from: string, to: string) => {
  const sources = production(), text = sources.get(file)!;
  expect(text).toContain(from);
  return sources.set(file, text.replace(from, to));
};

describe("T-052: the erasing call step's key", () => {
  it("passes the real sources", () => {
    expect(eraseRules(production())).toEqual([]);
  });

  it.each([
    ["alone in a route", "await lockErasePair(db, request.body.id);"],
    ["after a row lock", 'await db.query("SELECT 1 FROM friendships WHERE id = $1 FOR UPDATE", [1]); await lockErasePair(db, "x");'],
    ["after the pair keys", 'await lockPairKeys(db, [a, b], "shared"); await lockErasePair(db, "x");'],
    ["before the pair keys", 'await lockErasePair(db, "x"); await lockPairKeys(db, [a, b], "shared");'],
    ["under another name", 'const take = lockErasePair; await take(db, "x");'],
  ])("refuses it outside the step: %s", (_where, body) => {
    expect(eraseRules(production().set("friends/planted.ts", route(body)))).toEqual(["friends/planted.ts"]);
  });

  it.each([
    ["safety/routes.ts", 'await lockPairKeys(db, [me, target], "shared");'],
    ["calls/routes.ts", 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");'],
    ["consent/off.ts", "await lockPairKeys("],
  ])("refuses it in %s", (file, at) => {
    expect(eraseRules(changed(file, at, `await lockErasePair(db, "x"); ${at}`))).toEqual([file]);
  });

  // F-T-052-1604: as a typed constant the helper is no segment of its own, and its key would go unread.
  it("refuses a db.ts in which the helper is not found", () => {
    const sources = changed("db.ts", "function lockErasePair(", "const lockErasePair: Take = async function (");
    expect(eraseRules(sources)).toEqual(["db.ts"]);
  });

  const ORDER ="LEAST(a.lock_seq, b.lock_seq), GREATEST(a.lock_seq, b.lock_seq)";
  it.each([
    ["a shared key", "pg_advisory_xact_lock(LEAST(", "pg_advisory_xact_lock_shared(LEAST("],
    ["(hi, lo)", ORDER, "GREATEST(a.lock_seq, b.lock_seq), LEAST(a.lock_seq, b.lock_seq)"],
  ])("refuses a helper that takes %s", (_what, from, to) => {
    expect(eraseRules(changed("db.ts", from, to))).toEqual(["db.ts"]);
  });
});
