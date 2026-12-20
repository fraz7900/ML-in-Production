// F-T-029-381 (Opus r4, PR #118 at 68a9ba5). Copy alongside lock-sites.ts in services/backend/src as
// r4.test.ts and run `vitest run src/r4.test.ts`. It reads the 91eed5e fixtures that the PR commits.
// Valid code: a pool read in an `if` header, then a transaction key on the transaction's own client inside the block.
// 4a53312 scan: no violation (expected). 68a9ba5 scan: S0-5 "transaction key taken on the pool" (false positive),
// because POOL_KEY `[^;]*?` runs from `pool.query` across the `{` into the client.query statement.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";

const FIXTURES = fileURLToPath(new URL("./lock-sites-fixtures/91eed5e/", import.meta.url));
const base = new Map(["db.ts", "friends.ts", "safety/routes.ts", "rooms/media.ts"]
  .map((f) => [f, readFileSync(`${FIXTURES}${f}.txt`, "utf8")]));
const valid = [
  "export async function f(pool, client, a, b) {",
  '  if ((await pool.query("SELECT 1 FROM calls WHERE id = $1", [a])).rowCount === 0) {',
  '    await client.query("SELECT pg_advisory_xact_lock_shared(0, $1)", [b]);',
  "  }",
  "}",
].join("\n");

it("a pool read in a block header does not make a client key a pool key", () => {
  const issues = s0Violations(new Map(base).set("calls/extra.ts", valid));
  expect(issues.map((i) => i.rule.slice(0, 4))).not.toContain("S0-5");
});
