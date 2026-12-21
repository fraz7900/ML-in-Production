// T-029 S2b (design section 3, key table; consultant answer C3): the notice key R(x, y) = (-lo, hi) of the pair notice job, rule
// S0-7 of the lock-site scan. R is exclusive only, its FIRST int is negated (so it never meets A = (0, seq), P = (lo, hi) or
// C = (lo, -hi)), only `lockNoticeKey` takes it, it takes no A key, and no transaction that takes R also takes the pair keys, the
// call key or an old account helper: the job takes R and the notice row only.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

describe("notice key R in the lock-site scan (S0-7)", () => {
  const caller = (body: string) => `export async function job(db) {\n${body}\n}`;
  const withFile = (file: string, text: string) => new Map(production()).set(file, text);
  const withNoticeKey = (variant: string) => withFile("db.ts",
    production().get("db.ts")!.replace(/export async function lockNoticeKey[\s\S]*?\n}\n/, `${variant}\n`));
  const noticeKey = (query: string, before = "") => `export async function lockNoticeKey(db, ids) {\n${before}  await db.query(${query}, seqs);\n}`;
  const R = '"SELECT pg_advisory_xact_lock(-$1::int, $2::int)"';

  it("accepts the real sources and a job that takes only R", () => {
    expect(production().get("db.ts")).toContain("lockNoticeKey");
    expect(s0Violations(production())).toEqual([]);
    expect(s0Violations(withFile("consent/x.ts", caller("await lockNoticeKey(db, ids);")))).toEqual([]);
  });

  it.each<[string, Map<string, string>]>([
    ["a shared R", withNoticeKey(noticeKey('"SELECT pg_advisory_xact_lock_shared(-$1::int, $2::int)"'))],
    ["an R whose first int is not negated (collides with P)", withNoticeKey(noticeKey('"SELECT pg_advisory_xact_lock($1::int, $2::int)"'))],
    ["lockNoticeKey taking the A key too", withNoticeKey(noticeKey('"SELECT pg_advisory_xact_lock_shared(0, $1), pg_advisory_xact_lock(-$1::int, $2::int)"'))],
    // F-T-029-1441 / 1461: the helper itself takes R and nothing else; a key taken by a call inside it would be taken before R by
    // every job that calls it.
    ["lockNoticeKey also taking A and P (lockPairKeys)", withNoticeKey(noticeKey(R, '  await lockPairKeys(db, ids, "shared");\n'))],
    ["lockNoticeKey also taking C (lockCallKey)", withNoticeKey(noticeKey(R, '  await lockCallKey(db, ids, "shared");\n'))],
    ["lockNoticeKey also taking an old account helper (lockAccounts)", withNoticeKey(noticeKey(R, "  await lockAccounts(db, ids[0]);\n"))],
    ["R taken outside lockNoticeKey", withFile("consent/x.ts", caller('await db.query("SELECT pg_advisory_xact_lock(-$1::int, $2::int)", s);'))],
    ["a job that also takes the pair keys", withFile("consent/x.ts", caller('await lockNoticeKey(db, ids);\nawait lockPairKeys(db, ids, "shared");'))],
    ["a job that also takes the pair keys and the call key", withFile("consent/x.ts", caller('await lockNoticeKey(db, ids);\nawait lockPairKeys(db, ids, "shared");\nawait lockCallKey(db, ids, "shared");'))],
    // F-T-029-1464: the call key alone, so deleting it from the rule's list turns this case green.
    ["a job that takes the call key alone", withFile("consent/x.ts", caller('await lockNoticeKey(db, ids);\nawait lockCallKey(db, ids, "shared");'))],
    // F-T-029-1462: the same key with its placeholders swapped.
    ["R written with swapped placeholders (-$2, $1) outside lockNoticeKey", withFile("consent/x.ts", caller('await lockNoticeKey(db, ids);\nawait db.query("SELECT pg_advisory_xact_lock(-$2::int, $1::int)", s);'))],
    ["a job that also takes an old account helper", withFile("consent/x.ts", caller('await lockNoticeKey(db, ids);\nawait lockAccounts(db, ids[0]);'))],
  ])("rejects %s", (_name, sources) => {
    expect(s0Violations(sources).map(({ rule }) => rule.slice(0, 4))).toContain("S0-7");
  });
});
