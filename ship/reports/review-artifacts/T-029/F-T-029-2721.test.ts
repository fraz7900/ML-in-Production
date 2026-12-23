// Run as a backend src/*.test.ts with vitest run --no-fsModuleCache
import { expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { s0Violations } from "./lock-sites.js";
import { isolatedDatabase } from "./test-db.js";

it("F-T-029-2721 checks a top-level comma after a filtered derived table", async () => {
  const src = fileURLToPath(new URL(".", import.meta.url));
  const sources = new Map(readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter(x => x.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(x))
    .map(x => [x, readFileSync(src+x, "utf8")] as const));
  const sql = "SELECT a.id FROM (SELECT sender FROM friend_requests WHERE status = 'pending') r, accounts a WHERE a.id = r.sender FOR UPDATE OF a";
  const suite = await isolatedDatabase();
  try {
    const plan = await suite.pool.query("EXPLAIN " + sql);
    expect(plan.rows[0]["QUERY PLAN"]).toContain("LockRows");
    await suite.pool.query(sql);
  } finally { await suite.close(); }
  const violations = (q: string) => s0Violations(new Map(sources).set("chat.ts", sources.get("chat.ts") +
    '\nexport const pendingSenders = (db: import("pg").PoolClient) => db.query(' + JSON.stringify(q) + ');'));
  const caught = (q: string) => violations(q).some(v => v.rule.startsWith("S5d-2") && v.file === "chat.ts");
  expect(s0Violations(sources)).toEqual([]);
  expect(caught(sql.replace(" WHERE status = 'pending'", ""))).toBe(true);
  console.log("filtered query",violations(sql));
  expect(caught(sql)).toBe(true);
});
