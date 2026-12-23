// PR #171 final check (Opus), head a816ce57: the lock scan at 17903127, e8ecc2ba and a816ce57 on the same real sources.
// Needs data/pr171-opus-r3-support/lock-sites.old.ts (17903127) and data/pr171-opus-r3-support/lock-sites.r2.ts (e8ecc2ba), byte copies of those commits.
// Run from projects/yaarian: npx vitest run --config ../../data/pr171-opus-r3-support/vitest.config.mjs data/pr171-opus-r3-compare.test.ts
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { beforeAll, describe, expect, it } from "vitest";

const SRC = process.env.LOCK_SITES_SRC!;
const SCRATCH = fileURLToPath(new URL("./pr171-opus-r3-support/", import.meta.url));
interface Lock { mode: string; tables: string[]; statement: string; start: number; end: number }
interface Segment { file: string; name: string; line: number; text: string }
interface Scan {
  s0Violations(sources: ReadonlyMap<string, string>): Array<{ rule: string; file: string }>;
  segments(file: string, source: string): Segment[];
  segmentLocks(segment: Segment): { locks: Lock[] };
  sqlStatements(code: string): Array<{ text: string; start: number; end: number }>;
  rowLocks(statement: string, start: number, end: number): Lock[];
  stripComments(text: string): string;
}
const versions = {} as Record<"old" | "r2" | "head", Scan>;

beforeAll(async () => {
  const from = { old: `${SCRATCH}lock-sites.old.ts`, r2: `${SCRATCH}lock-sites.r2.ts`, head: `${SRC}lock-sites.ts` };
  for (const [name, path] of Object.entries(from) as Array<[keyof typeof from, string]>) {
    const copy = `${SCRATCH}internals-${name}.ts`;
    writeFileSync(copy, `${readFileSync(path, "utf8")}\nexport { segments, segmentLocks, sqlStatements, rowLocks, stripComments };\n`);
    versions[name] = await import(/* @vite-ignore */ copy) as Scan;
  }
});

const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
type Sources = Map<string, string>;
const rules = (scan: Scan, sources: Sources) => [...new Set(scan.s0Violations(sources).map(({ rule }) => rule.split(" ")[0]!))].sort();
function edit(sources: Sources, file: string, from: string, to: string, top = ""): Sources {
  const original = sources.get(file)!;
  expect(original).toContain(from);
  return new Map(sources).set(file, `${top}\n${original.replace(from, () => to)}`);
}

describe("real sources", () => {
  it("give 0 violations in all three versions", () => {
    for (const scan of Object.values(versions)) expect(scan.s0Violations(production())).toEqual([]);
  });

  // Every row lock of every file, module-level SQL included, and of every segment as the rules read it.
  it("give the same lock mode, tables and position for every locking statement", () => {
    const wholeFile = (scan: Scan) => [...production()].flatMap(([file, source]) => {
      const code = scan.stripComments(source);
      return scan.sqlStatements(code).flatMap(({ text, start, end }) => scan.rowLocks(text, start, end))
        .map((lock) => ({ file, ...lock }));
    });
    const bySegment = (scan: Scan) => [...production()].flatMap(([file, source]) => scan.segments(file, source))
      .flatMap((segment) => scan.segmentLocks(segment).locks.map((lock) => ({ file: segment.file, segment: segment.name, ...lock })));
    const locks = wholeFile(versions.old);
    console.log(`files=${production().size} whole-file locks=${locks.length} segment locks=${bySegment(versions.old).length}`);
    console.log(locks.map(({ file, mode, tables, statement }) => `${file} | FOR ${mode} | [${tables}] | ${statement.slice(0, 90)}`).join("\n"));
    expect(locks.length).toBeGreaterThan(20);
    for (const name of ["r2", "head"] as const) {
      expect(wholeFile(versions[name])).toEqual(locks);
      expect(bySegment(versions[name])).toEqual(bySegment(versions.old));
    }
  });
});

// A generated grammar of FROM lists, joins, repeated aliases, subqueries and OF lists. The generator knows which tables
// PostgreSQL locks; the head must name every accounts or calls lock among them (it may name more).
it("no generated statement hides a real accounts or calls lock from the head", () => {
  let seed = 171; // mulberry32
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = <T,>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
  const NAMES = ["accounts", "calls", "friendships", "a", "c"] as const;
  interface Item { sql: string; table: string; name: string }
  const item = (): Item => {
    const [only, table, gap] = [pick(["", "", "ONLY "]), pick(["accounts", "calls", "friendships", "blocks"]), pick(["", " ", " AS "])];
    const alias = gap === "" ? "" : pick(NAMES);
    return { sql: `${only}${table}${gap}${alias}`, table, name: alias || table };
  };
  const list = () => {
    const items = Array.from({ length: pick([1, 2, 2, 3]) }, item);
    const sql = items.map((entry, k) => (k === 0 ? entry.sql : pick([`, ${entry.sql}`, ` JOIN ${entry.sql} ON true`]))).join("");
    // A comma after JOIN ... ON is the backlog form F-T-029-2664: not generated.
    return { items, sql: /ON true,/.test(sql) ? items.map((entry) => entry.sql).join(", ") : sql };
  };
  // What PostgreSQL locks: the outer FROM items only, by their visible name when OF is given.
  const missed = { old: 0, r2: 0, head: 0 };
  const lostTruth: string[] = [];
  const statements = new Set<string>();
  for (let n = 0; n < 20_000; n++) {
    const outer = list();
    const inner = pick(["", ` AND EXISTS (SELECT 1 FROM ${list().sql})`]);
    const of = pick([[], [pick(outer.items).name], [pick(outer.items).name, pick(outer.items).name]]);
    const sql = `SELECT 1 FROM ${outer.sql} WHERE true${inner} FOR ${pick(["UPDATE", "NO KEY UPDATE", "SHARE", "KEY SHARE"])}${of.length ? ` OF ${of.join(", ")}` : ""}`;
    statements.add(sql);
    const truth = new Set(outer.items.filter((entry) => of.length === 0 || of.includes(entry.name)).map((entry) => entry.table));
    for (const name of ["old", "r2", "head"] as const) {
      const tables = versions[name].rowLocks(sql, 0, 0)[0]!.tables;
      const gone = ["accounts", "calls"].filter((table) => truth.has(table) && !tables.includes(table));
      if (gone.length > 0) { missed[name]++; if (name === "head") lostTruth.push(`${gone}: ${sql}`); }
    }
  }
  console.log(`distinct statements=${statements.size} statements with a missed real lock:`, missed);
  expect(lostTruth).toEqual([]);
});

// The four rules with a REQUIRE half and a FORBID half. `elsewhere` puts an alias of a key helper in another file.
describe("which names each half reads", () => {
  const local = 'async function prepare(db: PoolClient, ids: string[], mode?: string) { await one(db, "SELECT 1", ids); }';
  const elsewhere = (sources: Sources, name: string, alias = "prepare") =>
    new Map(sources).set("chat.ts", `import { ${name} as ${alias} } from "./db.js";\n${sources.get("chat.ts")!}`);
  const alias = (name: string, as: string) => `import { ${name} as ${as} } from "../db.js";`;
  const LOCK_CALL_KEYS = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");';
  const PRELOCK = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';
  const REPORT_KEYS = 'await lockPairKeys(db, [me, target], "shared");';
  const MEMBERSHIP = "await lockMembership(db, me, other);";

  it.each<[string, string, () => Sources]>([
    ["S0-2 exclusive key", "S0-2", () => elsewhere(edit(production(), "safety/routes.ts", MEMBERSHIP, "await prepare(db, [me]);", local), "lockMembership")],
    ["S0-6 pair keys", "S0-6", () => elsewhere(edit(production(), "calls/routes.ts", 'await lockPairKeys(db, pair, "shared");', "await prepare(db, pair);", local), "lockPairKeys")],
    ["S0-9 lockCall", "S0-9", () => elsewhere(edit(production(), "calls/routes.ts", LOCK_CALL_KEYS, 'await prepare(db, [initial.caller, initial.callee], "shared");', local), "lockPairKeys")],
    ["S0-10 prelock", "S0-10", () => elsewhere(edit(production(), "rooms/join-check.ts", PRELOCK, 'await prepare(db, [parties.caller, parties.callee], "shared");', local), "lockPairKeys")],
    ["S0-11 report keys", "S0-11", () => elsewhere(edit(production(), "safety/routes.ts", REPORT_KEYS, 'await prepare(db, [me, target], "shared");', local), "lockPairKeys")],
    ["S0-11 report share", "S0-11", () => elsewhere(edit(production(), "safety/routes.ts", "await shareAccountRows(db, [me, target]);", "await prepare(db, [me, target]);", local), "shareAccountRows")],
  ])("REQUIRE: %s is not satisfied by an alias elsewhere", (_name, rule, mutant) => {
    expect(rules(versions.old, mutant())).toContain(rule);
    expect(rules(versions.head, mutant())).toContain(rule);
  });

  it.each<[string, string, () => Sources]>([
    ["S0-2 old account helper", "S0-2", () => edit(production(), "safety/routes.ts", MEMBERSHIP, `${MEMBERSHIP}\n      await held(db, me, other);`, alias("lockAccounts", "held"))],
    ["S0-9 account helper in lockCall", "S0-9", () => edit(production(), "calls/routes.ts", LOCK_CALL_KEYS, `${LOCK_CALL_KEYS}\n  await held(db, [initial.caller]);`, alias("shareAccountRows", "held"))],
    ["S0-9 key in a call read", "S0-9", () => edit(production(), "calls/routes.ts", "const row = await one<CallRow & { projected_state", 'await keys(db as never, [requester], "shared");\n  const row = await one<CallRow & { projected_state', alias("lockPairKeys", "keys"))],
    ["S0-10 account helper in the prelock", "S0-10", () => edit(production(), "rooms/join-check.ts", PRELOCK, `${PRELOCK}\n    await held(db, [parties.caller]);`, alias("shareAccountRows", "held"))],
    ["S0-11 call key", "S0-11", () => edit(production(), "safety/routes.ts", REPORT_KEYS, `${REPORT_KEYS}\n      await ck(db, [me, target], "shared");`, alias("lockCallKey", "ck"))],
    ["S0-11 old account helper", "S0-11", () => edit(production(), "safety/routes.ts", REPORT_KEYS, `${REPORT_KEYS}\n      await held(db, me, target);`, alias("lockAccounts", "held"))],
  ])("FORBID: %s is found through an alias", (_name, rule, mutant) => { expect(rules(versions.head, mutant())).toContain(rule); });

  // F-T-029-2691: "exactly one key call and one share" (F-T-029-2322) is counted on the written name only.
  const SHARE = "await shareAccountRows(db, [me, target]);";
  const second = (call: string, top = "") => edit(production(), "safety/routes.ts", SHARE, `${SHARE}\n      ${call}`, top);
  it("control: S0-11 rejects a second key call or share under its own name", () => {
    expect(rules(versions.head, second('await lockPairKeys(db, [me, target], "exclusive");'))).toContain("S0-11");
    expect(rules(versions.head, second("await shareAccountRows(db, [target]);"))).toContain("S0-11");
  });
  it.each([["lockPairKeys", 'await again(db, [me, target], "exclusive");'], ["shareAccountRows", "await again(db, [target]);"]])(
    "F-T-029-2691: S0-11 rejects a second %s under an alias", (name, call) => {
      const mutant = second(call, alias(name, "again"));
      console.log(`2691 ${name}: old=${rules(versions.old, mutant)} r2=${rules(versions.r2, mutant)} head=${rules(versions.head, mutant)}`);
      expect(rules(versions.head, mutant)).toContain("S0-11");
    });
});
