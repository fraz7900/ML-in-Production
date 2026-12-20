// With the a5ea0dd backend src in scratch, overlay the reviewed lock-sites.ts
// and copy this file alongside it as lock-sites.r3.test.ts. From the backend
// run vitest run src/lock-sites.r3.test.ts. No DB, Git history or flags needed.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const base = new Map(["db.ts", "friends.ts", "safety/routes.ts", "rooms/media.ts"].map(
  (file) => [file, readFileSync(new URL(file, import.meta.url), "utf8")] as const,
));

it("clean a5ea0dd", () => expect(s0Violations(base)).toEqual([]));

function check(name: string, file: string, before: string, after: string, rule: string | null) {
  it(name, () => {
    const source = base.get(file)!;
    expect(source.split(before)).toHaveLength(2);
    const issues = s0Violations(new Map(base).set(file, source.replace(before, () => after)));
    const rules = issues.map(({rule}) => rule.slice(0, 4));
    if (rule === null) expect(rules).toEqual([]);
    else expect(rules).toContain(rule);
  });
}

check("membership shared",
  "db.ts",
  "  await lockPairKeys(db, [a, b], \"exclusive\");",
  "  await lockPairKeys(db, [a, b], \"shared\");",
  "S0-2");

check("skip shared guard only",
  "db.ts",
  "  if (seqs.length !== 2) return;",
  "  if (seqs.length !== 2 || pair === \"shared\") return;",
  "S0-1");

check("typed pool",
  "friends.ts",
  "      SELECT f.id, a.id AS friend, a.handle AS \"friendHandle\", f.since",
  "      SELECT f.id, a.id AS friend, a.handle AS \"friendHandle\", f.since, pg_advisory_xact_lock_shared(0, a.lock_seq)",
  "S0-5");

check("multiple sql",
  "safety/routes.ts",
  "      await lockMembership(db, me, other);",
  "      await lockMembership(db, me, other);\n      await pool.query(\"SELECT 1; SELECT pg_advisory_xact_lock_shared(0, 1)\");",
  "S0-5");

check("trailing comma",
  "db.ts",
  "  await lockPairKeys(db, [a, b], \"exclusive\");",
  "  await lockPairKeys(\n    db, [a, b], \"exclusive\",\n  );",
  null);

check("inverted modes",
  "db.ts",
  "  await db.query(pair === \"shared\" ? \"SELECT pg_advisory_xact_lock_shared($1, $2)\" : \"SELECT pg_advisory_xact_lock($1, $2)\", seqs);",
  "  await db.query(pair !== \"shared\" ? \"SELECT pg_advisory_xact_lock_shared($1, $2)\" : \"SELECT pg_advisory_xact_lock($1, $2)\", seqs);",
  "S0-1");

