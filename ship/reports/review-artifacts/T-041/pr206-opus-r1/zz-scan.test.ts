// Opus r1 probe: S0-12 on forms the new tests do not have. Prints what the rule says for each.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const root = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map((readdirSync(root, { recursive: true }) as string[])
  .filter((file) => file.endsWith(".ts") && !file.endsWith(".test.ts"))
  .map((file) => [file, readFileSync(`${root}${file}`, "utf8")]));

it("prints", () => {
  const forms: Array<[string, string, string]> = [
    ["real", "calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) SELECT id FROM calls WHERE state = 'accepted'"],
    ["real", "calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) UPDATE room_cleanup SET retry_at = now() WHERE state = 'x'"],
    ["real", "calls/routes.ts", "UPDATE calls SET state = 'ended'"],
    ["real", "rooms/media.ts", "UPDATE calls c SET room_sid = NULL, state='ended' WHERE c.id = $1"],
    ["real", "rooms/media.ts", "UPDATE calls SET room_sid = coalesce(room_sid, $2), state = 'ended' WHERE id = $1"],
    ["real", "rooms/media.ts", "UPDATE calls SET room_sid = NULL,\\n  state = 'ended' WHERE id = $1"],
    ["fine", "calls/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1 AND state = $2 RETURNING *"],
    ["fine", "rooms/media.ts", "UPDATE calls SET room_sid = coalesce(room_sid, $2) WHERE id = $1 AND state = 'accepted'"],
  ];
  for (const [kind, file, sql] of forms) {
    const sources = production();
    sources.set(file, `${sources.get(file)!}\nasync function rogue(db: { query: (sql: string) => unknown }) { await db.query(\`${sql}\`); }\n`);
    console.log(kind, "|", file, "|", sql, "=>", JSON.stringify(s0Violations(sources).filter((v) => v.rule.startsWith("S0-12")).map((v) => v.rule)));
  }
  expect(s0Violations(production()).filter((v) => v.file !== "lock-sites.ts")).toEqual([]);
});
