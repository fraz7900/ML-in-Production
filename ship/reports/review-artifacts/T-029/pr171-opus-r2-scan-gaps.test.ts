// PR #171 round 2 (Opus), head e8ecc2ba: reproductions for F-T-029-2661 to F-T-029-2666. Each named case is RED at that head
// unless its title starts with "control". To run it in the repo, copy it to services/backend/src/ unchanged.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = process.env.LOCK_SITES_SRC ?? fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
type Sources = Map<string, string>;

function edit(sources: Sources, file: string, from: string, to: string, top = ""): Sources {
  const original = sources.get(file)!;
  expect(original).toContain(from);
  return new Map(sources).set(file, `${top}\n${original.replace(from, () => to)}`);
}
const rulesOf = (sources: Sources) => s0Violations(sources).map(({ rule }) => rule.split(" ")[0]);

const JOIN = "rooms/join-check.ts";
const KEYS = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';
const HELPER = `export async function holdAccount(db: PoolClient, id: string) {
  await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE", [id]);
}`;
const joinCheck = (line: string, top = "", helper = HELPER) => {
  const sources = edit(production(), JOIN, KEYS, `${KEYS}\n    ${line}`, top);
  return new Map(sources).set("db.ts", `${sources.get("db.ts")!}\n${helper}`);
};
const statement = (sql: string) => joinCheck(`await db.query("${sql}", [parties.caller]);`);
const BOTH = expect.arrayContaining(["S0-10", "S5d-1"]);
const NAMED = 'import { holdAccount } from "../db.js";';
const STAR = 'import * as rows from "../db.js";';
const CALL = "await hold(db, parties.caller);";

it("control: the real sources pass", () => { expect(s0Violations(production())).toEqual([]); });

// Rejected at 17903127, accepted at e8ecc2ba: the alias map keeps one table per alias, and the new table reading now also reads
// the inner list, whose `a` replaces the outer `a` that OF names.
describe("F-T-029-2661 (regression): an alias reused inside a subquery hides the account lock", () => {
  const outer = (inner: string) => `SELECT 1 FROM accounts a WHERE a.id = $1 AND EXISTS (SELECT 1 FROM ${inner}) FOR KEY SHARE OF a`;
  it("control: a different inner alias is rejected", () => {
    expect(rulesOf(statement(outer("friendships f, blocks b")))).toEqual(BOTH);
  });
  it.each(["friendships f, blocks a", "ONLY blocks a", "friendships JOIN blocks a ON true"])("rejects it with the inner list %s", (inner) => {
    expect(rulesOf(statement(outer(inner)))).toEqual(BOTH);
  });
});

// Rejected at 17903127, accepted at e8ecc2ba: S0-6 and S0-2 REQUIRE a match, so a name that some other file aliases to a key
// helper now satisfies them, although the local function of that name takes no key.
describe("F-T-029-2662 (regression): an alias in another file satisfies a rule that requires the keys", () => {
  const local = 'async function prepare(db: PoolClient, ids: string[]) { await one(db, "SELECT 1", ids); }';
  const elsewhere = (sources: Sources, name: string) =>
    new Map(sources).set("chat.ts", `import { ${name} as prepare } from "./db.js";\n${sources.get("chat.ts")!}`);
  const noPairKeys = () => edit(production(), "calls/routes.ts", 'await lockPairKeys(db, pair, "shared");', "await prepare(db, pair);", local);
  const noMembershipKey = () => edit(production(), "safety/routes.ts", "await lockMembership(db, me, other);", "await prepare(db, [me]);", local);
  it("control: both are rejected while no other file has the alias", () => {
    expect(rulesOf(noPairKeys())).toContain("S0-6");
    expect(rulesOf(noMembershipKey())).toContain("S0-2");
  });
  it("S0-6: lockCallKey without the pair keys", () => { expect(rulesOf(elsewhere(noPairKeys(), "lockPairKeys"))).toContain("S0-6"); });
  it("S0-2: block without the exclusive pair key", () => { expect(rulesOf(elsewhere(noMembershipKey(), "lockMembership"))).toContain("S0-2"); });
});

describe("F-T-029-2663: ways to name or call a helper that the scan does not follow", () => {
  it("control: the helper under its own name is rejected", () => {
    expect(rulesOf(joinCheck("await holdAccount(db, parties.caller);", NAMED))).toEqual(BOTH);
  });
  it.each<[string, string, string, string?]>([
    ["destructuring rename", `const { holdAccount: hold } = rows;\n    ${CALL}`, STAR],
    ["let", `let hold = holdAccount;\n    ${CALL}`, NAMED],
    ["typed const", `const hold: typeof holdAccount = holdAccount;\n    ${CALL}`, NAMED],
    ["const with a cast", `const hold = holdAccount as Locker;\n    ${CALL}`, NAMED],
    ["const chosen by a condition", `const hold = late ? holdAccount : other;\n    ${CALL}`, NAMED],
    ["const over two lines", `const hold =\n      holdAccount;\n    ${CALL}`, NAMED],
    ["two-level member", `const hold = lib.rows.holdAccount;\n    ${CALL}`, STAR],
    [".bind", "const hold = holdAccount.bind(null, db);\n    await hold(parties.caller);", NAMED],
    [".call", "await holdAccount.call(null, db, parties.caller);", NAMED],
    ["passed as a value", "await run(db, holdAccount);", NAMED],
    ["object member with another name", "const ops = { hold: holdAccount };\n    await ops.hold(db, parties.caller);", NAMED],
    ["own name with a type argument", "await holdAccount<Row>(db, parties.caller);", NAMED],
    ["default export", CALL, 'import hold from "../db.js";', `${HELPER}\nexport default holdAccount;`],
  ])("%s", (_name, line, top, helper) => { expect(rulesOf(joinCheck(line, top, helper))).toEqual(BOTH); });

  // The real join check already uses the conditional form: `const decide = ... ? decideRoomStarted : decideUnderLock`.
  const inDecision = () => {
    const from = "const { call, accounts, friendship, now } = await lockCall(db, row.room_name);";
    return edit(production(), JOIN, from, `${from}\n  await db.query("SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE", [call.caller]);`);
  };
  it("control: a lock in the real decideUnderLock is rejected by S5d-1", () => { expect(rulesOf(inDecision())).toContain("S5d-1"); });
  it("a lock in the real decideUnderLock is rejected by S0-10, whose prelock calls it", () => { expect(rulesOf(inDecision())).toContain("S0-10"); });
});

describe("F-T-029-2664: table forms that the scan does not read", () => {
  it.each([
    "SELECT 1 FROM public.accounts WHERE id = $1 FOR KEY SHARE",
    "SELECT 1 FROM ONLY (accounts) WHERE id = $1 FOR KEY SHARE",
    "SELECT 1 FROM (SELECT 1) s, accounts a WHERE a.id = $1 FOR KEY SHARE OF a",
    "SELECT 1 FROM unnest($1::text[]) u, accounts a WHERE a.id = u FOR KEY SHARE OF a",
    "SELECT 1 FROM calls c JOIN friendships f ON f.id = c.friendship_id, accounts a WHERE a.id = $1 FOR KEY SHARE OF a",
    "SELECT 1 FROM (accounts a JOIN calls c ON c.caller = a.id) FOR KEY SHARE OF a",
    "DELETE FROM accounts WHERE id = $1",
    "LOCK TABLE calls, accounts IN SHARE MODE",
    "UPDATE public.accounts SET handle = handle WHERE id = $1",
  ])("%s", (sql) => { expect(rulesOf(statement(sql))).toEqual(BOTH); });
});

describe("F-T-029-2665: S0-2 reads accounts with its own older pattern", () => {
  const BLOCK = "await lockMembership(db, me, other);";
  const block = (from: string) => edit(production(), "safety/routes.ts", BLOCK, `${BLOCK}\n      await db.query("SELECT 1 FROM ${from} FOR UPDATE");`);
  const FORMS = ["ONLY accounts", "calls c, accounts a", "calls c JOIN accounts a ON true"];
  it.each(FORMS)("control: S0-1 rejects FROM %s", (from) => { expect(rulesOf(block(from))).toContain("S0-1"); });
  it.each(FORMS)("S0-2 rejects FROM %s", (from) => { expect(rulesOf(block(from))).toContain("S0-2"); });
});

describe("F-T-029-2666: S0-6 and S0-7 find their key helper only by its own name", () => {
  it("S0-6: an aliased lockCallKey without the pair keys", () => {
    const dropped = edit(production(), "calls/routes.ts", 'await lockPairKeys(db, pair, "shared");', "");
    expect(rulesOf(dropped)).toContain("S0-6"); // control: own name
    expect(rulesOf(edit(dropped, "calls/routes.ts", 'await lockCallKey(db, pair, "exclusive");', 'await callKey(db, pair, "exclusive");',
      'import { lockCallKey as callKey } from "../db.js";'))).toContain("S0-6");
  });
  it("S0-7: an aliased lockNoticeKey beside a pair key", () => {
    const from = "await lockNoticeKey(db, [pair.account_a, pair.account_b]);";
    const pairKey = 'await lockPairKeys(db, [pair.account_a], "shared");';
    expect(rulesOf(edit(production(), "consent/notice.ts", from, `${from}\n${pairKey}`))).toContain("S0-7"); // control: own name
    expect(rulesOf(edit(production(), "consent/notice.ts", from, `await noticeKey(db, [pair.account_a, pair.account_b]);\n${pairKey}`,
      'import { lockNoticeKey as noticeKey } from "../db.js";'))).toContain("S0-7");
  });
});
