// T-029, PR #171 extra pass (D-256 a): two side effects of the alias and table-list reading.
// F-T-029-2662/2681: a rule that REQUIRES a key must not be satisfied by a name that another file aliases to a key helper.
// F-T-029-2661/2682: one name may stand for several tables, so a reused alias or a later table name must not hide `accounts`.
// The cases follow the round-2 reviewers' saved reproductions; each mutates the real sources.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
type Sources = Map<string, string>;

function edit(sources: Sources, file: string, from: string, to: string, top = ""): Sources {
  const original = sources.get(file)!;
  expect(original).toContain(from);
  return new Map(sources).set(file, `${top}\n${original.replace(from, () => to)}`);
}
const prepend = (sources: Sources, file: string, code: string): Sources =>
  new Map(sources).set(file, `${code}\n${sources.get(file) ?? ""}`);
const rulesOf = (sources: Sources) => s0Violations(sources).map(({ rule }) => rule.split(" ")[0]);

it("control: the real sources pass", () => {
  expect(s0Violations(production())).toEqual([]);
});

describe("F-T-029-2662 and 2681: an alias in another file does not satisfy a rule that requires the keys", () => {
  const PAIR_KEYS = 'await lockPairKeys(db, pair, "shared");';
  const MEMBERSHIP_KEY = "await lockMembership(db, me, other);";
  const LOCAL = 'async function prepare(db: PoolClient, ids: string[]) { await one(db, "SELECT 1", ids); }';
  // A local function of an unrelated name, and a member call, each in place of the key call. Neither takes a key.
  const forms: Array<[string, string, string, (name: string) => [string, string]]> = [
    ["a local function and an aliased import elsewhere", "await prepare(db, pair);", "await prepare(db, [me]);",
      (name) => ["chat.ts", `import { ${name} as prepare } from "./db.js";`]],
    ["a member call and an aliased export elsewhere", "await job.lock();", "await job.lock();",
      (name) => ["barrel.ts", `export { ${name} as lock } from "./db.js";`]],
  ];

  describe.each(forms)("%s", (_form, pairCall, membershipCall, elsewhere) => {
    const noPairKeys = () => edit(production(), "calls/routes.ts", PAIR_KEYS, pairCall, LOCAL);
    const noMembershipKey = () => edit(production(), "safety/routes.ts", MEMBERSHIP_KEY, membershipCall, LOCAL);
    const aliased = (sources: Sources, name: string) => prepend(sources, ...elsewhere(name));

    it("control: both are rejected while no other file has the alias", () => {
      expect(rulesOf(noPairKeys())).toContain("S0-6");
      expect(rulesOf(noMembershipKey())).toContain("S0-2");
    });

    it("S0-6: lockCallKey without the pair keys", () => {
      expect(rulesOf(aliased(noPairKeys(), "lockPairKeys"))).toContain("S0-6");
    });

    it("S0-2: block without the exclusive pair key", () => {
      expect(rulesOf(aliased(noMembershipKey(), "lockMembership"))).toContain("S0-2");
    });
  });
});

// The exact 2681 shapes of the Astra reproduction: a helper that calls a parameter's own method, and a block route that does.
describe("F-T-029-2681: a member call is not the function another file exports under its name", () => {
  const checkOrder = () => prepend(production(), "db.ts", `export async function checkOrder(job: { lock(): Promise<void> }, args: Parameters<typeof lockCallKey>) {
  await job.lock();
  await lockCallKey(...args);
}`);
  // The whole block route, up to the next route or the end of the file.
  const emptyBlock = () => {
    const sources = production();
    const original = sources.get("safety/routes.ts")!;
    const changed = original.replace(/ {2}app\.post\("\/v1\/blocks"[\s\S]*?(?=\n {2}app\.|\n\}\n)/,
      () => '  app.post("/v1/blocks", async () => { await job.lock(); });');
    expect(changed).not.toBe(original);
    return prepend(new Map(sources).set("safety/routes.ts", changed), "exclusive.ts",
      'export async function takeExclusive(db: PoolClient, ids: [string,string]) { await lockPairKeys(db, ids, "exclusive"); }');
  };

  it("S0-6, with and without the export elsewhere", () => {
    expect(rulesOf(checkOrder())).toContain("S0-6");
    expect(rulesOf(prepend(checkOrder(), "barrel.ts", 'export { lockPairKeys as lock } from "./db.js";'))).toContain("S0-6");
  });

  it("S0-2, with and without the export elsewhere", () => {
    expect(rulesOf(emptyBlock())).toContain("S0-2");
    expect(rulesOf(prepend(emptyBlock(), "barrel.ts", 'export { takeExclusive as lock } from "./exclusive.js";'))).toContain("S0-2");
  });
});

describe("F-T-029-2661 and 2682: one name may stand for several tables", () => {
  const KEYS = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';
  const statement = (sql: string) =>
    edit(production(), "rooms/join-check.ts", KEYS, `${KEYS}\n    await db.query("${sql}", [parties.caller]);`);
  const BOTH = expect.arrayContaining(["S0-10", "S5d-1"]);
  const outer = (inner: string) =>
    `SELECT 1 FROM accounts a WHERE a.id = $1 AND EXISTS (SELECT 1 FROM ${inner}) FOR KEY SHARE OF a`;

  it("control: a different inner alias is rejected", () => {
    expect(rulesOf(statement(outer("friendships f, blocks b")))).toEqual(BOTH);
  });

  it.each(["friendships f, blocks a", "ONLY blocks a", "friendships JOIN blocks a ON true"])(
    "rejects an alias reused by the inner list %s", (inner) => {
      expect(rulesOf(statement(outer(inner)))).toEqual(BOTH);
    });

  it.each([
    ["an alias that a later table is named after, OF",
      "SELECT 1 FROM accounts AS calls, calls c WHERE calls.id = c.caller AND calls.id = $1 FOR UPDATE OF calls"],
    ["a table name reused as an inner alias, no OF",
      "SELECT 1 FROM accounts WHERE EXISTS (SELECT 1 FROM calls accounts) FOR UPDATE"],
    ["an alias later used as a table name, OF",
      "SELECT 1 FROM accounts blocks WHERE EXISTS (SELECT 1 FROM blocks) FOR KEY SHARE OF blocks"],
  ])("rejects %s", (_name, sql) => {
    expect(rulesOf(statement(sql))).toEqual(BOTH);
  });
});
