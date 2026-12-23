// Run inside src/ of a backend copy. Prints how S0-12 sees each form.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { s0Violations } from "./lock-sites.js";
const SRC = fileURLToPath(new URL(".", import.meta.url));
const prod = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((e) => e.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(e))
  .map((e) => [e, readFileSync(`${SRC}${e}`, "utf8")] as const));
const see = (file: string, sql: string) => {
  const s = prod();
  s.set(file, `${s.get(file)!}\nasync function rogue(db: { query: (sql: string) => unknown }) { await db.query(\`${sql}\`); }\n`);
  return s0Violations(s).filter((v) => v.rule.startsWith("S0-12")).map((v) => v.rule);
};
const bad: [string, string][] = [
  ["safety/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1"],
  ["safety/routes.ts", "WITH due AS (SELECT id FROM calls WHERE caller = $1) UPDATE calls SET state = 'ended' WHERE id IN (SELECT id FROM due)"],
  ["safety/routes.ts", "WITH due AS (SELECT id FROM calls WHERE caller = $1) UPDATE calls c SET state = 'ended' FROM due WHERE c.id = due.id"],
  ["calls/routes.ts", "WITH due AS (SELECT id FROM calls WHERE caller = $1) UPDATE calls SET state = 'ended' WHERE id IN (SELECT id FROM due)"],
  ["safety/routes.ts", "DELETE FROM consents WHERE account_id = $1; UPDATE calls SET state = 'ended' WHERE id = $1"],
  ["safety/routes.ts", "UPDATE calls SET room_retry_at = (SELECT now() WHERE true), state = 'ended' WHERE id = $1"],
  ["safety/routes.ts", 'UPDATE "calls" SET "state" = \'ended\' WHERE id = $1'],
  ["safety/routes.ts", "UPDATE public.calls SET state = 'ended' WHERE id = $1"],
  ["safety/routes.ts", "INSERT INTO calls AS c (id) VALUES ($1) ON CONFLICT DO NOTHING"],
];
const good: [string, string][] = [
  ["calls/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1 AND state = $2"],
  ["calls/routes.ts", "UPDATE calls c SET state = 'ended' WHERE c.id = $1 AND c.state = 'accepted' RETURNING *"],
  ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULL WHERE id = $1 AND state = 'accepted'"],
  ["rooms/media.ts", "UPDATE calls SET room_ready_at = CASE WHEN state = 'accepted' THEN clock_timestamp() END WHERE id = $1"],
  ["rooms/media.ts", "UPDATE room_provisioning SET state = 'released' WHERE call_id = $1"],
];
const out: string[] = [];
it("prints", { timeout: 40_000 }, () => {
  for (const [f, q] of bad) out.push(["SHOULD REPORT", see(f, q).length ? "reported" : "MISSED  ", f, "|", q].join(" "));
  for (const [f, q] of good) out.push(["SHOULD PASS  ", see(f, q).length ? "FALSE ALARM" : "passes", f, "|", q].join(" "));
  writeFileSync(process.env.OUT!, out.join("\n") + "\n");
  expect(s0Violations(prod()).filter((v) => v.rule.startsWith("S0-12"))).toEqual([]);
});
