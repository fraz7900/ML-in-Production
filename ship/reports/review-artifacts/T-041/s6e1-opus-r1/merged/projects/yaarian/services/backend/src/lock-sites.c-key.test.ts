// T-030 slice 6a (D-182): the call key C(x, y) = (lo, -hi) of lock-coupling-design section 3, and its place in the lock-site
// scan. It must not collide with A(x) = (0, lock_seq), P(x, y) = (lo, hi) or R(x, y) = (-lo, hi): lock_seq is a positive
// identity and lo < hi, so A has a zero class and a positive object, P two positives, C a positive class and a negative
// object, R a negative class. The scan keeps `lockCallKey` the only function that takes C, after the A and P keys.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { lockCallKey, lockPairKeys, transact } from "./db.js";
import { s0Violations } from "./lock-sites.js";
import { isolatedDatabase, skipDbTests } from "./test-db.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

describe.skipIf(skipDbTests)("C key space (requires compose)", { timeout: 30_000 }, () => {
  let suite: Awaited<ReturnType<typeof isolatedDatabase>>;
  beforeAll(async () => { suite = await isolatedDatabase(); }, 15_000);
  afterAll(async () => { await suite?.close(); }, 15_000);

  async function accounts() {
    const ids = [`acct_${Math.random().toString(36).slice(2)}`, `acct_${Math.random().toString(36).slice(2)}`];
    for (const id of ids) await suite.pool.query("INSERT INTO accounts (id, handle, terms_version, declared_adult) VALUES ($1, $1, '2026-12-16', true)", [id]);
    return ids;
  }

  it("takes (lo, -hi) in the two-int space, and never blocks or is blocked by A or P for the same pair", async () => {
    const ids = await accounts();
    const seqs = (await suite.pool.query<{ lock_seq: number }>("SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [ids])).rows.map((r) => r.lock_seq);
    const seen = await transact(suite.pool, async (db) => {
      await lockCallKey(db, ids, "shared");
      return (await db.query<{ classid: string; objid: string; objsubid: number; mode: string }>(
        "SELECT classid::int8 AS classid, objid::int8 AS objid, objsubid, mode FROM pg_locks WHERE locktype = 'advisory' AND pid = pg_backend_pid()")).rows;
    });
    expect(seen).toEqual([{ classid: String(seqs[0]), objid: String(2 ** 32 - seqs[1]!), objsubid: 2, mode: "ShareLock" }]);
    // C exclusive held by one transaction; A shared and P exclusive taken by another for the same pair: no wait.
    await transact(suite.pool, async (holder) => {
      await lockCallKey(holder, ids, "exclusive");
      await transact(suite.pool, async (other) => {
        await other.query("SET LOCAL lock_timeout = '300ms'");
        await lockPairKeys(other, ids, "exclusive");
      });
    });
  });
});

describe("C key in the lock-site scan (D-182)", () => {
  const caller = (body: string) => `export async function off(db) {\n${body}\n}`;
  const withFile = (file: string, text: string) => new Map(production()).set(file, text);
  // The real db.ts with its lockCallKey function replaced by a variant, so a mutation never depends on its exact text.
  const withCallKey = (variant: string) => withFile("db.ts",
    production().get("db.ts")!.replace(/export async function lockCallKey[\s\S]*?\n}\n/, `${variant}\n`));
  const callKey = (query: string) => `export async function lockCallKey(db, ids, mode) {\n  await db.query(${query}, seqs);\n}`;

  it("accepts the real sources and a keyed caller", () => {
    expect(s0Violations(production())).toEqual([]);
    expect(s0Violations(withFile("consent/x.ts", caller('await lockPairKeys(db, ids, "shared");\nawait lockCallKey(db, ids, "shared");')))).toEqual([]);
  });

  it.each<[string, Map<string, string>]>([
    ["F-T-030-1204 only exclusive C collides with P", withCallKey(callKey('mode === "shared" ? "SELECT pg_advisory_xact_lock_shared($1::int, -$2::int)" : "SELECT pg_advisory_xact_lock($1::int, $2::int)"'))],
    ["a C key whose object is not negated (collides with P)", withCallKey(callKey('"SELECT pg_advisory_xact_lock_shared($1::int, $2::int)"'))],
    ["a negated key outside lockCallKey", withFile("consent/x.ts", caller('await db.query("SELECT pg_advisory_xact_lock($1::int, -$2::int)", s);'))],
    ["lockCallKey taking the A key too", withCallKey(callKey('"SELECT pg_advisory_xact_lock_shared(0, $1), pg_advisory_xact_lock_shared($1::int, -$2::int)"'))],
    ["lockCallKey called before the pair keys", withFile("consent/x.ts", caller('await lockCallKey(db, ids, "shared");\nawait lockPairKeys(db, ids, "shared");'))],
    ["lockCallKey called with no pair keys", withFile("consent/x.ts", caller('await lockCallKey(db, ids, "shared");'))],
  ])("rejects %s", (_name, sources) => {
    expect(s0Violations(sources).map(({ rule }) => rule.slice(0, 4))).toContain("S0-6");
  });
});
