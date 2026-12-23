// T-029 S5d-2 (backend-wide P-static rule): no production file takes an explicit account row lock (except the reviewed own-row
// FOR NO KEY UPDATE sites of S0-1), a table LOCK touching accounts, DELETE FROM accounts, INSERT INTO accounts ... ON CONFLICT DO
// UPDATE, or any deleted account-lock helper (directly, aliased, or through any callee including deliver() callbacks). Covers
// F-T-029-2465 (unaliased JOIN), 2521 (DELETE, LOCK list, comma join, schema-qualified, upsert), 2522 (whole backend) and 2541.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const pStatic = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5d-2"));
const s09 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-9"));
const s5c1 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5c-1"));
const s5d1 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5d-1"));
const s5b1 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S5b-1"));

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, () => to);
  expect(changed, `${file} must contain ${from}`).not.toBe(original);
  return new Map(sources).set(file, changed);
}
function append(file: string, code: string): Map<string, string> {
  const sources = production();
  return new Map(sources).set(file, `${sources.get(file)!}\n${code}`);
}

const POST_KEY = 'await lockCallKey(db, pair, "exclusive");';
const DELETED_HELPERS = ["lockAccounts", "lockFriendship", "lockActiveFriendship", "activeFriendship", "shareAccountRows"];

describe("S5d-2 (P-static): backend-wide no account row lock", () => {
  it("the real production sources pass with zero violations", () => {
    const sources = production();
    expect(pStatic(sources)).toEqual([]);
    expect(s0Violations(sources)).toEqual([]);
  });

  it("allows the reviewed own-row FOR NO KEY UPDATE, profile UPDATE, account INSERT and lockMembership", () => {
    const sources = production();
    expect(sources.get("consent/routes.ts")).toContain("FOR NO KEY UPDATE");
    expect(sources.get("profiles.ts")).toContain("UPDATE accounts SET interests");
    expect(sources.get("auth/routes.ts")).toContain("INSERT INTO accounts");
    expect(sources.get("db.ts")).toContain("export async function lockMembership(");
    expect(pStatic(sources)).toEqual([]);
  });

  it.each([
    ["SELECT ... FOR UPDATE", "SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE"],
    ["SELECT ... FOR NO KEY UPDATE", "SELECT 1 FROM accounts WHERE id = $1 FOR NO KEY UPDATE"],
    ["SELECT ... FOR SHARE", "SELECT 1 FROM accounts WHERE id = $1 FOR SHARE"],
    ["SELECT ... FOR KEY SHARE", "SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE"],
    ["DELETE FROM accounts (2521, 2541)", "DELETE FROM accounts WHERE id = $1"],
    ["DELETE FROM ONLY accounts (2541)", "DELETE FROM ONLY accounts WHERE id = $1"],
    ["DELETE FROM public.accounts", "DELETE FROM public.accounts WHERE id = $1"],
    ["LOCK TABLE accounts", "LOCK TABLE accounts IN SHARE MODE"],
    ["LOCK TABLE calls, accounts (2521)", "LOCK TABLE calls, accounts IN SHARE MODE"],
    ["LOCK calls, public.accounts", "LOCK calls, public.accounts IN ROW SHARE MODE"],
    ["unaliased first table followed by JOIN accounts (2465)", "SELECT 1 FROM friendships JOIN accounts a ON a.id = friendships.account_a WHERE friendships.id = $1 FOR UPDATE OF a"],
    ["comma join with FOR UPDATE (2521)", "SELECT 1 FROM calls c, accounts a WHERE c.id = $1 AND a.id = c.caller FOR UPDATE"],
    ["unaliased comma join", "SELECT 1 FROM calls, accounts FOR KEY SHARE"],
    ["schema-qualified public.accounts (2521)", "SELECT 1 FROM public.accounts WHERE id = $1 FOR KEY SHARE"],
    ["quoted schema-qualified name", 'SELECT 1 FROM "public"."accounts" WHERE id = $1 FOR SHARE'],
    ["upsert ON CONFLICT DO UPDATE (2521)", "INSERT INTO accounts (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET receive_calls = true"],
  ])("rejects %s in a non-exempt file", (_name, sql) => {
    expect(pStatic(append("chat.ts", `export const bad = (db: never) => db.query(${JSON.stringify(sql)});`))).not.toEqual([]);
  });

  // The merge of the two table readers (tokenizer and FROM/JOIN comma lists): each row needs the union or a multi-valued name.
  it.each([
    ["comma join after a bracketed FROM item", "SELECT 1 FROM unnest($1) u, accounts a FOR KEY SHARE"],
    ["comma join inside a CTE", "WITH x AS (SELECT 1 FROM calls c, accounts a FOR UPDATE) SELECT 1 FROM x"],
    ["starred table (F-T-029-2621)", "SELECT 1 FROM accounts* WHERE id = $1 FOR UPDATE"],
    ["schema-qualified alias reused in a subquery",
      "SELECT 1 FROM public.accounts a WHERE EXISTS (SELECT 1 FROM public.blocks a) FOR KEY SHARE OF a"],
  ])("rejects %s (merged table readers)", (_name, sql) => {
    expect(pStatic(append("chat.ts", `export const bad = (db: never) => db.query(${JSON.stringify(sql)});`))).not.toEqual([]);
  });

  it.each([
    ["control: SELECT ... FOR UPDATE","SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE"],
    ["DELETE FROM accounts (2521, 2541)", "DELETE FROM accounts WHERE id = $1"],
    ["DELETE FROM ONLY accounts (2541)", "DELETE FROM ONLY accounts WHERE id = $1"],
    ["LOCK TABLE calls, accounts (2521)", "LOCK TABLE calls, accounts IN SHARE MODE"],
    ["comma join (2521)", "SELECT 1 FROM calls c, accounts a WHERE c.id = $1 AND a.id = c.caller FOR UPDATE"],
    ["schema-qualified public.accounts (2521)", "SELECT 1 FROM public.accounts WHERE id = $1 FOR KEY SHARE"],
    ["upsert (2521)", "INSERT INTO accounts (id) VALUES ($1) ON CONFLICT (id) DO UPDATE SET receive_calls = true"],
  ])("S0-9 and S5c-1 reject POST /v1/calls with %s", (_name, sql) => {
    const mutated = mutate("calls/routes.ts", POST_KEY, `${POST_KEY}\n      await db.query(${JSON.stringify(sql)}, [me]);`);
    expect(s09(mutated)).not.toEqual([]);
    expect(s5c1(mutated)).not.toEqual([]);
  });

  it("F-T-029-2601: rejects a CTE UPDATE accounts in calls/** and rooms/**", () => {
    const cteUpdate = "WITH u AS (UPDATE accounts SET status = 'banned' WHERE id = $1 RETURNING id) SELECT id FROM u";
    const callsMutated = mutate("calls/routes.ts", POST_KEY, `${POST_KEY}\n      await db.query(${JSON.stringify(cteUpdate)}, [me]);`);
    expect(s09(callsMutated)).not.toEqual([]);
    expect(s5c1(callsMutated)).not.toEqual([]);
    const roomsMutated = append("rooms/sweep.ts", `export const bad = (db: never) => db.query(${JSON.stringify(cteUpdate)});`);
    expect(s5d1(roomsMutated)).not.toEqual([]);
  });

  it("S5b-1 catches unaliased first table followed by JOIN accounts (F-T-029-2465)", () => {
    const mutated = mutate("consent/routes.ts", 'await lockPairKeys(db, [row.account_a, row.account_b], "shared");',
      'await db.query("SELECT 1 FROM friendships JOIN accounts a ON a.id = friendships.account_a WHERE friendships.id = $1 FOR UPDATE OF a", [row.id]);');
    expect(s5b1(mutated)).not.toEqual([]);
  });

  it.each(["chat.ts", "profiles.ts", "rooms/media.ts", "rooms/sweep.ts"])("rejects a new lockAccounts caller in %s (F-T-029-2522)", (file) => {
    const code = `\nexport async function holdBoth(db: never, a: string, b: string, call: string) {
  await lockAccounts(db, a, b);
  await db.query("SELECT 1 FROM calls WHERE id = $1 FOR UPDATE", [call]);
}\n`;
    expect(pStatic(append(file, code))).not.toEqual([]);
  });

  it.each(DELETED_HELPERS)("rejects deleted helper %s anywhere, including aliased", (helper) => {
    expect(pStatic(append("chat.ts", `export const bad = (db: never) => ${helper}(db);`))).not.toEqual([]);
    expect(pStatic(append("chat.ts", `import { ${helper} as h } from "./db.js";\nexport const bad = (db: never) => h(db);`))).not.toEqual([]);
  });

  it("follows calls inside deliver() callbacks", () => {
    const sources = append("db.ts", 'export async function hiddenDelete(db: never) { await db.query("DELETE FROM accounts WHERE id = $1", [1]); }');
    sources.set("chat.ts", `${sources.get("chat.ts")!}\nexport function wrap(deliver: any) { deliver([1], async () => { await hiddenDelete(null as never); }); }`);
    expect(pStatic(sources).map(({ file }) => file)).toContain("chat.ts");
  });

  it("rejects shareAccountRows restored in safety/routes.ts or lockMembership", () => {
    const report = mutate("safety/routes.ts", 'await lockPairKeys(db, [me, target], "shared");',
      'await lockPairKeys(db, [me, target], "shared");\n      await shareAccountRows(db, [me, target]);');
    expect(pStatic(report)).not.toEqual([]);
    const membership = mutate("db.ts", 'await lockPairKeys(db, [a, b], "exclusive");',
      'await lockPairKeys(db, [a, b], "exclusive");\n  await shareAccountRows(db, [a, b]);');
    expect(pStatic(membership)).not.toEqual([]);
  });

  it("ignores DELETE/LOCK/accounts mentioned only in comments or plain SELECTs", () => {
    expect(pStatic(append("chat.ts", `// DELETE FROM accounts WHERE id = $1\nexport const ok = (db: never) => db.query("SELECT id, handle FROM accounts WHERE id = $1", [1]);`))).toEqual([]);
  });

  it("F-T-029-2604: accepts ordinary text such as 'could not lock both accounts'", () => {
    const msg = 'export const refuse = () => { throw new Error("could not lock both accounts"); };';
    expect(s0Violations(append("chat.ts", msg))).toEqual([]);
    expect(s0Violations(append("calls/routes.ts", msg))).toEqual([]);
  });
});
