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
    // One place inserts the account of a person (T-048 S3a moved it); the other two seed and test data.
    expect([...sources].filter(([, text]) => text.includes("INSERT INTO accounts")).map(([file]) => file).sort())
      .toEqual(["auth/replace.ts", "join-fixtures.ts", "seed.ts"]);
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

// F-T-029-2721: S5d-2 fails closed. A row lock or LOCK statement that mentions accounts is refused however its tables read.
describe("S5d-2 (P-static): a lock that mentions accounts is refused", () => {
  const query = (sql: string) => `export const bad = (db: never) => db.query(${JSON.stringify(sql)});`;
  const caught = (sql: string) => pStatic(append("chat.ts", query(sql))).map(({ file }) => file);

  it("F-T-029-2721: a comma after a filtered derived table, with and without the inner WHERE", () => {
    const sql = "SELECT a.id FROM (SELECT sender FROM friend_requests WHERE status = 'pending') r, accounts a "
      + "WHERE a.id = r.sender FOR UPDATE OF a";
    expect(s0Violations(production())).toEqual([]);
    expect(caught(sql.replace(" WHERE status = 'pending'", ""))).toEqual(["chat.ts"]);
    expect(caught(sql)).toEqual(["chat.ts"]);
  });

  it.each([
    ["public.accounts", "SELECT 1 FROM public.accounts WHERE id = $1 FOR UPDATE"],
    ["ONLY (accounts)", "SELECT 1 FROM ONLY (accounts) WHERE id = $1 FOR UPDATE"],
    ["comma after a subquery", "SELECT 1 FROM (SELECT 1 FROM calls WHERE id = $1) s, accounts a FOR SHARE OF a"],
    ["comma after JOIN ... ON", "SELECT 1 FROM calls c JOIN friendships f ON f.id = c.friendship_id, accounts a FOR UPDATE OF a"],
    ["comma after JOIN ... USING", "SELECT 1 FROM calls JOIN room_cleanup USING (call_id), accounts a FOR KEY SHARE OF a"],
    ["LOCK TABLE calls, accounts", "LOCK TABLE calls, accounts IN SHARE MODE"],
    ["alias of a starred table", "SELECT 1 FROM accounts* a WHERE a.id = $1 FOR UPDATE OF a"],
    ["starred table before accounts", "SELECT 1 FROM calls* c, accounts a FOR NO KEY UPDATE OF a"],
    ["a comment inside the clause", "SELECT 1 FROM calls c JOIN friendships f ON true, accounts a FOR /* x */ UPDATE OF a"],
    ["a line comment inside the clause", "SELECT 1 FROM accounts FOR -- x\nUPDATE"],
    ["';' between the table and the clause", "SELECT 1 FROM accounts WHERE handle = ';' FOR UPDATE"],
    ["LOCK after a block comment", "/* x */ LOCK TABLE accounts"],
    ["LOCK after a line comment", "-- x\nLOCK TABLE accounts"],
    ["LOCK in a DO block", "DO $$ BEGIN LOCK TABLE ACCOUNTS; END $$"],
    ["LOCK after a statement and a comment", "SELECT 1; -- x\nLOCK TABLE accounts"],
    ["LOCK after a placeholder", "${x} LOCK TABLE accounts"],
    ["LOCK in a function body", "CREATE FUNCTION f() RETURNS void AS $$ BEGIN LOCK TABLE accounts; END $$ LANGUAGE plpgsql"],
    ["quotes as the only separators", 'SELECT 1 FROM"accounts"FOR UPDATE'],
  ])("refuses %s", (_name, sql) => {
    expect(caught(sql)).toEqual(["chat.ts"]);
  });

  it("refuses a second LOCK beside the own-row statement in the same literal", () => {
    const mutated = mutate("consent/routes.ts", "WHERE id = $1 FOR NO KEY UPDATE",
      "WHERE id = $1 FOR NO KEY UPDATE; -- x\\nLOCK TABLE accounts");
    expect(pStatic(mutated).map(({ file }) => file)).toEqual(["consent/routes.ts"]);
  });

  it.each([
    ["a read of accounts without a lock", "SELECT id, status FROM accounts WHERE id = $1"],
    ["a lock on calls that mentions account_id", "SELECT account_id, accounts_handle FROM calls WHERE account_id = $1 FOR UPDATE"],
  ])("accepts %s", (_name, sql) => {
    expect(caught(sql)).toEqual([]);
  });

  const OWN_ROW = "SELECT status FROM accounts WHERE id = $1 FOR NO KEY UPDATE";

  it("accepts the own-row statement in its own function", () => {
    const sources = production();
    expect(sources.get("consent/routes.ts")).toContain(OWN_ROW);
    expect(pStatic(sources)).toEqual([]);
  });

  it.each(["chat.ts", "consent/routes.ts"])("refuses the own-row statement in any other function (%s)", (file) => {
    const copy = `export async function copied(db: never, req: never) {
  const me = await viewer(req);
  await lockPairKeys(db, [me], "shared");
  await one(db, "${OWN_ROW}", [me]);
}`;
    expect(pStatic(append(file, copy)).map((violation) => violation.file)).toEqual([file]);
  });
});

describe("T-048 S3a: the replacement key and the exclusive account key", () => {
  const found = (sources: Map<string, string>) =>
    s0Violations(sources).filter(({ rule }) => rule.startsWith("T-048")).map(({ file }) => file);
  const taking = (key: string, call = "pg_advisory_xact_lock") =>
    `export async function other(db: never) { await db.query("SELECT ${call}(${key})", [1]); }`;

  it.each([
    ["an exclusive account key in a route", "chat.ts", taking("0, $1")],
    ["an exclusive account key in a second helper", "db.ts", taking("0, lock_seq")],
    ["the try form", "calls/routes.ts", taking("0, $1", "pg_try_advisory_xact_lock")],
    ["casts", "calls/routes.ts", taking("0::int, $1::int")],
    ["an exclusive account key beside the replacement key", "auth/replace.ts", taking("0, $1")],
    ["the replacement key elsewhere", "db.ts", taking("0, 0")],
    ["the replacement key in the one closing (T-052 E2)", "auth/close-account.ts", taking("0, 0")],
    ["a key passed as two values", "chat.ts", taking("$1, $2")],
    ["two values with casts", "db.ts", taking("$1::int, $2::int")],
    ["a value and a column (F-T-048-166)", "chat.ts", taking("$1, a.lock_seq")],
    ["two columns", "chat.ts", taking("a.lock_seq, b.lock_seq")],
    ["a CAST of a value", "chat.ts", taking("CAST($1 AS int), $2")],
    ["a negated value outside its helper", "chat.ts", taking("-$1::int, $2::int")],
    ["upper case", "chat.ts", taking("0, 0", "PG_ADVISORY_XACT_LOCK")],
  ])("rejects %s", (_, file, code) => {
    expect(found(append(file, code))).toEqual([file]);
  });

  it.each(["$1, $2", "$1::int, lock_seq"])("rejects the key (%s) in the status helper (F-T-048-203)", (key) => {
    expect(found(mutate("db.ts", "xact_lock(0, lock_seq)", `xact_lock(${key})`))).toEqual(["db.ts"]);
  });

  // F-T-048-141 with the spellings of the earlier reviews (124, 166, 203): each one appended as a new function.
  const appended = (file: string, call: string, key: string) =>
    append(file, `export async function other(db: never) { await db.query(\`SELECT ${call}(${key})\`, [1]); }`);
  const EXCLUSIVE = "pg_advisory_xact_lock";
  const SHARED = "pg_advisory_xact_lock_shared";

  it.each([
    [EXCLUSIVE, "0, 0"], ["PG_ADVISORY_XACT_LOCK", "0, 0"], ["Pg_Advisory_Xact_Lock", "0, $1"],
    ["PG_ADVISORY_XACT_LOCK", "0, $1"], [EXCLUSIVE, "0 ::int, $1"], [EXCLUSIVE, "0:: int, $1"],
    [EXCLUSIVE, "0 :: int4, 0 ::int"], [EXCLUSIVE, "0, $1"], [EXCLUSIVE, "0, lock_seq"],
    [SHARED, "0, 0"], [SHARED, "0 ::int, 0:: int"], ["PG_ADVISORY_XACT_LOCK_SHARED", "0, 0"],
    ["pg_try_advisory_xact_lock", "0, 0"], ["pg_try_advisory_xact_lock_shared", "0, 0"],
    ["PG_TRY_ADVISORY_XACT_LOCK", "0, $1"], ["pg_catalog.pg_advisory_xact_lock", "0, 0"],
    [EXCLUSIVE, "$1, $2"], ["PG_ADVISORY_XACT_LOCK", "$1, $2"], ["pg_try_advisory_xact_lock", "$1, $2"],
    [EXCLUSIVE, "${ZERO}, 0"],
    [EXCLUSIVE, "${a}, ${b}"], [EXCLUSIVE, "${f(a, b)}, 0"], [EXCLUSIVE, "a.lock_seq, b.lock_seq"],
    [EXCLUSIVE, "0, a.lock_seq"], [EXCLUSIVE, "$1, a.lock_seq"], [EXCLUSIVE, "CAST($1 AS int), $2"],
    [EXCLUSIVE, "least($1, $2), 5"], [EXCLUSIVE, "(0), 0"], [EXCLUSIVE, "/* c */ 0, 0"], [EXCLUSIVE, "'0', '0'"],
    [EXCLUSIVE, "- 0, 0"], [EXCLUSIVE, "(SELECT lock_seq FROM accounts WHERE id = $1), 0"],
  ])("refuses %s(%s) in another file", (call, key) => {
    expect(found(appended("chat.ts", call, key))).toContain("chat.ts");
  });

  it("refuses a key of two values that is written outside every function", () => {
    expect(found(append("chat.ts", 'const TAKE = "SELECT pg_advisory_xact_lock($1, $2)";'))).toEqual(["chat.ts"]);
  });

  // A session lock shares its keys with the transaction locks, so S0-5 has to read it in any letter case too.
  it.each(["PG_ADVISORY_LOCK", "PG_ADVISORY_LOCK_SHARED", "PG_TRY_ADVISORY_LOCK", "Pg_Advisory_Unlock_All"])(
    "refuses the session form %s", (call) => {
      // On a line of its own: S0-5 passes over the line of a function declaration.
      const code = `export async function other(db: never) {\n  await db.query("SELECT ${call}(0, 0)");\n}`;
      expect(s0Violations(append("chat.ts", code)).map(({ rule }) => rule.slice(0, 4))).toContain("S0-5");
    });

  it("reads the one media send fence in any letter case too", () => {
    const fence = (from: string, to: string) => s0Violations(mutate("rooms/media.ts", from, to))
      .filter(({ rule }) => rule.startsWith("S0-5")).map(({ file }) => file);
    expect(fence("pg_advisory_unlock(", "PG_ADVISORY_UNLOCK(")).toEqual([]);
    expect(fence("pg_advisory_lock(", "PG_TRY_ADVISORY_LOCK(")).toEqual(["rooms/media.ts"]);
  });

  it.each([
    ["chat.ts", SHARED, "0, $1"], ["chat.ts", SHARED, "0 ::int, lock_seq"], ["chat.ts", SHARED, "$1, $2"],
    ["chat.ts", "PG_ADVISORY_XACT_LOCK_SHARED", "0, $1"], ["auth/replace.ts", SHARED, "0, 0"],
    ["chat.ts", EXCLUSIVE, "786195022"], ["chat.ts", EXCLUSIVE, "hashtext($1)"],
    ["chat.ts", EXCLUSIVE, "hashtextextended($1, 0)"], ["chat.ts", EXCLUSIVE, "($1)::bigint"],
    ["chat.ts", EXCLUSIVE, "(least($1, $2))::bigint"],
  ])("allows in %s %s(%s)", (file, call, key) => {
    // These rules only: S0-1 takes the first function with a shared account key for the key function, wherever it stands.
    expect(found(appended(file, call, key))).toEqual([]);
  });

  it("rejects the replacement key in the status helper, and allows the shared account key anywhere", () => {
    expect(found(mutate("db.ts", "xact_lock(0, lock_seq)", "xact_lock(0, 0)"))).toEqual(["db.ts"]);
    expect(found(append("chat.ts", taking("0, $1", "pg_advisory_xact_lock_shared")))).toEqual([]);
  });
});
