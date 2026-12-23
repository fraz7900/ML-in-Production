// S0-12 evasions: `want` is what the rule text promises, `got` is what the scan reports. Copy to services/backend/src.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((e) => e.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(e))
  .map((e) => [e, readFileSync(`${SRC}${e}`, "utf8")] as const));

type Where = "fn" | "finishCall" | "actions" | "create";
const scan = (file: string, sql: string, where: Where = "fn") => {
  const sources = production();
  const text = sources.get(file) ?? "";
  const line = `await db.query(\`${sql}\`);`;
  const put = {
    fn: () => `${text}\nasync function rogue(db: { query: (s: string) => unknown }) { ${line} }\n`,
    finishCall: () => text.replace("const cleanupPending = await queueRoomCleanup(db, deliver, services, call.id);", (x) => `${line}\n  ${x}`),
    actions: () => text.replace('if (action === "end") return finishCall', (x) => `${line}\n      ${x}`),
    create: () => text.replace("const ringStart = await dbNow(db);", (x) => `${line}\n      ${x}`),
  }[where]();
  expect(put).not.toBe(text);
  return [...new Set(s0Violations(sources.set(file, put)).map((v) => v.rule.slice(0, 6)))].join(",");
};

const C = "calls/routes.ts";
const S = "safety/routes.ts";
const ROWS: Array<[string, boolean, string, string, Where?]> = [
  ["alias AS c", true, S, "UPDATE calls AS c SET state = 'ended' WHERE c.id = $1"],
  ["alias c", true, S, "UPDATE calls c SET state = 'ended' WHERE c.id = $1"],
  ["alias c in calls/, no state", true, C, "UPDATE calls c SET state = 'ended' WHERE c.id = $1"],
  ["quoted name", true, S, "UPDATE \"calls\" SET state = 'ended' WHERE id = $1"],
  ["SET (state, x) =", true, S, "UPDATE calls SET (state, accepted_at) = ('ended', NULL) WHERE id = $1"],
  ["MERGE", true, S, "MERGE INTO calls c USING (SELECT 1) s ON c.id = $1 WHEN MATCHED THEN UPDATE SET state = 'ended'"],
  ["other place delivery.ts (outside the four folders by design)", false, "delivery.ts", "UPDATE calls SET state = 'ended' WHERE id = $1"],
  ["INSERT in friends.ts (outside by design)", false, "friends.ts", "INSERT INTO calls (id) VALUES ($1)"],
  ["INSERT with alias in safety/", true, S, "INSERT INTO calls AS c (id) VALUES ($1)"],
  ["state only in RETURNING", true, C, "UPDATE calls SET state = 'ended' WHERE id = $1 RETURNING state"],
  ["state only in an SQL comment", true, C, "UPDATE calls SET state = 'ended' WHERE id = $1 /* state = 'accepted' */"],
  ["state of another table", true, C, "UPDATE calls SET state = 'ended' WHERE id IN (SELECT call_id FROM room_provisioning WHERE state = 'released')"],
  ["state = state", true, C, "UPDATE calls SET state = 'ended' WHERE id = $1 AND state = state"],
  ["state OR true", true, C, "UPDATE calls SET state = 'ended' WHERE id = $1 AND (state = 'ringing' OR true)"],
  ["no WHERE", true, C, "UPDATE calls SET state = 'ended'"],
  ["second UPDATE in finishCall", true, C, "UPDATE calls SET state = 'ringing' WHERE id = $1", "finishCall"],
  ["second UPDATE in actions with the known phrase", true, C, "UPDATE calls SET state = 'ended' WHERE state <> 'ringing' OR ring_expires_at > clock_timestamp()", "actions"],
  ["second UPDATE in actions", true, C, "UPDATE calls SET state = 'ended' WHERE id = $1", "actions"],
  ["second INSERT in POST without DO NOTHING", true, C, "INSERT INTO calls (id) VALUES ($1)", "create"],
  ["DO NOTHING only in an SQL comment", true, C, "INSERT INTO calls (id) VALUES ($1) /* ON CONFLICT DO NOTHING */", "create"],
  ["false alarm: room column write naming state in WHERE, rooms/", false, "rooms/media.ts", "UPDATE calls SET room_ready_at = NULL WHERE id = $1 AND state = 'accepted'"],
];

it("prints what S0-12 sees", () => {
  const out = ROWS.map(([name, want, file, sql, where]) => {
    const got = scan(file, sql, where);
    return `${got.includes("S0-12") === want ? "ok " : "GAP"} want=${want} got=${got || "-"}  ${name}`;
  });
  console.log(out.join("\n"));
}, 60_000);
