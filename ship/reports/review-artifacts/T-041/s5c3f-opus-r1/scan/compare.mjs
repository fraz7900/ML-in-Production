// Same samples through the lock scan at 3849048e (old), ce1edd91 (base) and f96cd1d4 (head).
import { readdirSync, readFileSync } from "node:fs";
import { s0Violations as old } from "./old.ts";
import { s0Violations as base } from "./base.ts";
import { s0Violations as head } from "./head.ts";

const SRC = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design/projects/yaarian/services/backend/src/";
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")]));
const scans = { old, base, head };
for (const [name, scan] of Object.entries(scans)) console.log("real code", name, scan(production()).length);

const S = String.raw;
// q: the quote of the TypeScript literal. The sample is the literal exactly as written in source.
const samples = [
  // [should be reported?, file, quote, literal text, note]
  [1, "calls/routes.ts", "`", S`${"${x ? \"UPDATE calls SET state = 'ended' WHERE id = $1\" : \"UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'\"}"} RETURNING *`, "1601"],
  [1, "calls/routes.ts", "`", "WITH a AS (UPDATE calls SET state = 'ended', end_kind = $$it's$$ WHERE id = $1) UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'", "1601 CTE"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET room_sid = NULL -- path \\\\\n , state = 'ended' WHERE id = $1", "1602"],
  [1, "rooms/routes.ts", "`", "UPDATE calls SET room_sid = NULLIF(room_sid, $$)$$), state = 'ended' WHERE id = $1", "1621"],
  [1, "calls/routes.ts", "'", S`WITH a AS (UPDATE calls SET state = \'ended\' WHERE id = $1) UPDATE calls SET state = \'expired\' WHERE id = $2 AND state = \'ringing\'`, "1622"],
  [1, "rooms/media.ts", "`", "-- old room \\\\\nUPDATE calls SET state = 'ended' WHERE id = $1", "1623 update"],
  [1, "rooms/media.ts", "`", "-- old room \\\\\nINSERT INTO calls SELECT * FROM x", "1623 insert"],
  // my own
  [1, "calls/routes.ts", "'", S`WITH a AS (UPDATE calls SET state = \'ended\' WHERE id = $1) SELECT id FROM calls WHERE state = \'accepted\'`, "single quoted, SELECT after"],
  [1, "calls/routes.ts", "\"", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) SELECT id FROM calls WHERE state = 'accepted'", "double quoted"],
  [1, "calls/routes.ts", "`", "WITH a AS (UPDATE calls SET state = 'ended', end_kind = $k1$)('$k1$ WHERE id = $1) SELECT 1 FROM calls WHERE state = 'x'", "tag with digit"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = $$)$$, b = $$)$$, state = 'ended' WHERE id = $1", "two dollar texts"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = $${n}, b = $$)$$, state = 'ended' WHERE id = $${m}", "numbered and dollar mixed"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = $x$ $$)$$ $x$, state = 'ended' WHERE id = $1", "nested tags"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = E'it\\\\'s)', state = 'ended' WHERE id = $1", "E-string, escaped apostrophe"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = 'it''s)', state = 'ended' WHERE id = $1", "doubled apostrophe"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = 'x\\\\', state = 'ended' WHERE id = $1", "value ends in a backslash"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = 'x\\\\', b = f(')'), state = 'ended' WHERE id = $1", "value ends in backslash, then bracket text"],
  [1, "calls/routes.ts", "`", "WITH a AS (UPDATE calls SET state = 'ended', k = 'x\\\\' WHERE id = $1) SELECT 1 FROM calls WHERE state = 'accepted'", "CTE, value ends in a backslash"],
  [1, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended' WHERE id = $1 -- a \\\\n AND state = 'ringing'", "comment with escaped backslash + n"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = NULL, -- a \\\\\\\\\n state = 'ended' WHERE id = $1", "four backslashes"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = NULL,\\\r\n state = 'ended' WHERE id = $1", "CRLF continued"],
  [1, "rooms/media.ts", "`", "-- x \\\\\r\nUPDATE calls SET state = 'ended' WHERE id = $1", "CRLF, two backslashes"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = NULL,\\\n\\\n state = 'ended' WHERE id = $1", "two continued lines in a row"],
  [1, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended' WHERE id = $1 RETURNING state", "RETURNING"],
  [1, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended' WHERE id = $1 AND id IN (SELECT id FROM calls); UPDATE calls SET a = 1 WHERE state = 'x'", "two statements"],
  [1, "calls/routes.ts", "`", "UPDATE calls SET note = 'then UPDATE calls SET x', state = 'ended' WHERE id = $1", "words in a value: named limit"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET note = 'then UPDATE calls SET x', state = 'ended' WHERE id = $1", "words in a value, rooms: named limit"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET note = $$ WHERE $$, state = 'ended' WHERE id = $1", "WHERE in dollar text"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET note = ' WHERE ', state = 'ended' WHERE id = $1", "WHERE in a value"],
  [1, "rooms/media.ts", "`", "UPDATE calls SET a = $$x$$ || $${n} || f($1), state = 'ended' WHERE id = $${m}", "dollar text then number"],
  // must pass
  [0, "calls/routes.ts", "'", S`UPDATE calls SET state = \'ended\' WHERE id = $1 AND state = \'accepted\'`, "single quoted, own check"],
  [0, "calls/routes.ts", "'", S`UPDATE calls SET state = \'ended\', end_kind = \')\' WHERE id = $1 AND state = \'accepted\'`, "single quoted, bracket in a value"],
  [0, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended', k = $$)$$ WHERE id = $1 AND state = 'accepted'", "dollar bracket, own check"],
  [0, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended', k = $a$it's)$a$ WHERE id = $1 AND state = 'accepted'", "dollar tag, own check"],
  [0, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended', k = 'x\\\\' WHERE id = $1 AND state = 'accepted'", "backslash value, own check"],
  [0, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended', k = E'it\\\\'s)' WHERE id = $1 AND state = 'accepted'", "E-string, own check"],
  [0, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended' WHERE id = $${a.length} AND state = ANY($${b.length})", "numbered parameters"],
  [0, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended', k = 'a$$b' WHERE id = f($1) AND note <> 'c$$d' AND state = 'accepted'", "$$ inside ordinary values"],
  [0, "calls/routes.ts", "`", "UPDATE calls SET state = 'ended' WHERE id = $1 -- why\\\\\n AND state = 'accepted'", "comment with two backslashes, own check"],
];
for (const [bad, file, quote, text, note] of samples) {
  const run = (scan) => {
    const sources = production();
    sources.set(file, `${sources.get(file)}\nasync function rogue(db: { query: (sql: string) => unknown }) { await db.query(${quote}${text}${quote}); }\n`);
    return scan(sources).filter(({ rule }) => rule.startsWith("S0-12")).length;
  };
  const r = Object.fromEntries(Object.entries(scans).map(([name, scan]) => [name, run(scan)]));
  const wrong = (r.head > 0) !== Boolean(bad);
  console.log(`${wrong ? "WRONG" : "ok   "} want ${bad ? ">0" : " 0"} old ${r.old} base ${r.base} head ${r.head}  ${note}`);
}
