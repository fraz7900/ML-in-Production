// T-029 S5d-1 and S0-10 (F-T-029-2641, F-T-029-2642): the lock-site scan must see an account row lock taken through an
// aliased callee, or written as `FROM ONLY accounts`, in a comma list, or joined to a table that has no alias. Each case
// adds one line to the real join check, after the pair keys; a lock must be rejected, a read or a calls-only lock allowed.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

const FILE = "rooms/join-check.ts";
const KEYS = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';

interface Mutant { line: string; top?: string; helper?: string }

function mutate({ line, top = "", helper = "" }: Mutant): Map<string, string> {
  const sources = production();
  const original = sources.get(FILE)!;
  expect(original).toContain(KEYS);
  return new Map(sources)
    .set(FILE, `${top}\n${original.replace(KEYS, () => `${KEYS}\n    ${line}`)}`)
    .set("db.ts", `${sources.get("db.ts")!}\n${helper}`);
}
const rulesOf = (mutant: Mutant) => s0Violations(mutate(mutant)).map(({ rule }) => rule.split(" ")[0]);

const query = (sql: string) => `await db.query("${sql}", [parties.caller]);`;
const helper = (sql: string) => `export async function holdAccount(db: PoolClient, id: string) {
  await db.query("${sql}", [id]);
}`;
const LOCK_SQL = "SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE";
const HELPER = helper(LOCK_SQL);
const imported = (specifiers: string) => `import { ${specifiers} } from "../db.js";`;
const CALL_HOLD = "await hold(db, parties.caller);";

// The ways a call site can name the helper.
const ALIASES: Record<string, Mutant> = {
  "an aliased import": { line: CALL_HOLD, top: imported("holdAccount as hold"), helper: HELPER },
  "an aliased import split over lines": { line: CALL_HOLD, top: imported("\n  holdAccount\n    as hold,\n"), helper: HELPER },
  "a local const alias": { line: `const hold = holdAccount;\n    ${CALL_HOLD}`, top: imported("holdAccount"), helper: HELPER },
  "a namespace member alias": {
    line: `const hold = rows.holdAccount;\n    ${CALL_HOLD}`, top: 'import * as rows from "../db.js";', helper: HELPER,
  },
  "a local alias of an aliased import": {
    line: `const hold = held;\n    ${CALL_HOLD}`, top: imported("holdAccount as held"), helper: HELPER,
  },
  "an aliased re-export": { line: CALL_HOLD, top: imported("hold"), helper: `${HELPER}\nexport { holdAccount as hold };` },
  "an exported const alias": { line: CALL_HOLD, top: imported("hold"), helper: `${HELPER}\nexport const hold = holdAccount;` },
};

const COMMA = "SELECT 1 FROM calls c, accounts a WHERE a.id = c.caller AND a.id = $1";
const JOINED = "SELECT 1 FROM calls JOIN accounts a ON a.id = calls.caller WHERE a.id = $1";
const TABLE_FORMS: Record<string, string> = {
  ONLY: "SELECT 1 FROM ONLY accounts WHERE id = $1 FOR KEY SHARE",
  "a comma list, OF the account alias": `${COMMA} FOR KEY SHARE OF a`,
  "a comma list, no OF": `${COMMA} FOR KEY SHARE`,
  "a comma list with ONLY": "SELECT 1 FROM calls AS c, ONLY accounts AS a WHERE a.id = $1 FOR KEY SHARE OF a",
  "a JOIN after a table without an alias": `${JOINED} FOR KEY SHARE OF a`,
};

describe("S0-10 and S5d-1: an account row lock is found however it is named or written", () => {
  it("the real sources pass", () => {
    expect(s0Violations(production())).toEqual([]);
  });

  it.each(Object.entries({
    "a raw statement": { line: query(LOCK_SQL) },
    "a helper under its own name": { line: "await holdAccount(db, parties.caller);", top: imported("holdAccount"), helper: HELPER },
    "a known helper under an alias": { line: "await hold(db, [parties.caller]);", top: imported("shareAccountRows as hold") },
  } satisfies Record<string, Mutant>))("control: rejects %s", (_name, mutant) => {
    expect(rulesOf(mutant)).toEqual(expect.arrayContaining(["S0-10", "S5d-1"]));
  });

  it.each(Object.entries(ALIASES))("F-T-029-2641: rejects a helper called through %s", (_name, mutant) => {
    expect(rulesOf(mutant)).toEqual(expect.arrayContaining(["S0-10", "S5d-1"]));
  });

  it.each(Object.entries(TABLE_FORMS))("F-T-029-2642: rejects a lock written with %s", (_name, sql) => {
    expect(rulesOf({ line: query(sql) })).toEqual(expect.arrayContaining(["S0-10", "S5d-1"]));
  });

  // D-207: a statement split over two literals is a documented text limit (comment above accountRowHelpers), not a finding.
  it("misses a statement split over two literals (D-207)", () => {
    const line = 'await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR KEY SHARE", [parties.caller]);';
    expect(rulesOf({ line })).toEqual([]);
  });
});

describe("S0-10 and S5d-1: the new forms still allow a plain account read and a lock on calls only", () => {
  const PLAIN_READ = "SELECT status FROM accounts WHERE id = $1";
  const CALL_ROW = "SELECT 1 FROM calls WHERE id = $1 FOR UPDATE";

  it.each(Object.entries({
    "a plain account read": PLAIN_READ,
    "a lock on calls only": CALL_ROW,
  }))("through every alias form: %s", (_name, sql) => {
    for (const [name, mutant] of Object.entries(ALIASES)) {
      const rewritten = { ...mutant, helper: mutant.helper!.replace(LOCK_SQL, sql) };
      expect(rewritten.helper, name).not.toBe(mutant.helper);
      expect(rulesOf(rewritten), name).toEqual([]);
    }
  });

  it.each(Object.entries({
    "a plain read FROM ONLY accounts": "SELECT status FROM ONLY accounts WHERE id = $1",
    "a plain read in a comma list": COMMA,
    "a plain read joined to a table without an alias": JOINED,
    "a lock FROM ONLY calls": "SELECT 1 FROM ONLY calls WHERE id = $1 FOR UPDATE",
  }))("allows %s", (_name, sql) => {
    expect(rulesOf({ line: query(sql) })).toEqual([]);
  });

  // F-T-029-2721: S5d-2 refuses any lock that mentions accounts. S0-10 and S5d-1 read the OF list and stay quiet. S5d-2 reports
  // once per file that reaches the line, so the distinct rule names are compared.
  it.each(Object.entries({
    "a comma list locking OF calls only": `${COMMA} FOR UPDATE OF c`,
    "a JOIN locking OF calls only": `${JOINED} FOR UPDATE OF calls`,
  }))("leaves to S5d-2 alone %s", (_name, sql) => {
    expect([...new Set(rulesOf({ line: query(sql) }))]).toEqual(["S5d-2"]);
  });
});

// F-T-029-2641, the same rule for the lookups that judge a call site's own name: an aliased key function in a call read (S0-9)
// or a notice job (S0-7).
describe("S0-9 and S0-7: an aliased key function is still a key", () => {
  it.each([
    ["S0-9", "calls/routes.ts", "const row = await one<CallRow & { projected_state", 'await keys(db as never, [requester], "shared");'],
    ["S0-7", "consent/notice.ts", "await lockNoticeKey(db, [pair.account_a, pair.account_b]);", 'await keys(db, [pair.account_a], "shared");'],
  ])("%s rejects it in %s", (rule, file, anchor, line) => {
    const sources = production();
    const original = sources.get(file)!;
    expect(original).toContain(anchor);
    const changed = `${imported("lockPairKeys as keys")}\n${original.replace(anchor, () => `${line}\n    ${anchor}`)}`;
    expect(s0Violations(new Map(sources).set(file, changed)).map((violation) => violation.rule.split(" ")[0])).toContain(rule);
  });
});
