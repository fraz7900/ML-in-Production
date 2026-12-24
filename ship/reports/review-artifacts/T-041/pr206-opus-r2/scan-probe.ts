// Compares rule S0-12 at 3849048e (lock-sites-old.ts) and aa65f224 on sample texts. Run: node data/pr206-opus-r2/scan-probe.ts
import { readdirSync, readFileSync } from "node:fs";

import { s0Violations as newScan } from "../../projects/yaarian/services/backend/src/lock-sites.ts";
import { s0Violations as oldScan } from "./lock-sites-old.ts";

const SRC = new URL("../../projects/yaarian/services/backend/src/", import.meta.url).pathname;
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

const C = "calls/routes.ts";
const R = "rooms/media.ts";
const T = "`";
const bad = "UPDATE calls SET state = 'ended' WHERE id = $1";
const good = "UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'";

// [label, file, the literal as written in the source, violations wanted]
const samples: Array<[string, string, string, number]> = [
  ["plain bad", C, `${T}${bad}${T}`, 1],
  ["plain outside", R, `${T}${good}${T}`, 1],
  ["two statements, first bad", C, `${T}${bad}; ${good}${T}`, 1],
  ["two statements, second bad", C, `${T}${good}; ${bad}${T}`, 1],
  ["CTE bad, then good", C, `${T}WITH a AS (${bad}) ${good}${T}`, 1],
  ["CTE good, then bad", C, `${T}WITH a AS (${good}) ${bad}${T}`, 1],
  ["two CTEs, first bad", C, `${T}WITH a AS (${bad}), b AS (${good}) SELECT 1${T}`, 1],
  ["two CTEs, second bad", C, `${T}WITH a AS (${good}), b AS (${bad}) SELECT 1${T}`, 1],
  ["template choice, first bad", C, `${T}\${x ? "${bad}" : "${good}"} RETURNING *${T}`, 1],
  ["template choice, second bad", C, `${T}\${x ? "${good}" : "${bad}"} RETURNING *${T}`, 1],
  ["template choice outside", R, `${T}\${x ? "${bad}" : "${good}"} RETURNING *${T}`, 2],
  ["SQL string of one backslash, CTE bad then good", C, `${T}WITH a AS (UPDATE calls SET state = 'ended', note = '\\\\' WHERE id = $1) ${good}${T}`, 1],
  ["odd apostrophe ($$it's$$), CTE bad then good", C, `${T}WITH a AS (UPDATE calls SET state = 'ended', note = $$it's$$ WHERE id = $1) ${good}${T}`, 1],
  ["comment ends with a backslash, then a line break", R, `${T}UPDATE calls SET room_sid = NULL -- path \\\\\n , state = 'ended' WHERE id = $1${T}`, 1],
  ["comment, then escaped tab", R, `${T}UPDATE calls SET room_sid = NULL, -- x\\n\\tstate = 'ended' WHERE id = $1${T}`, 1],
  ["comment line continued by backslash (still a comment)", C, `${T}UPDATE calls SET state = 'ended' -- x \\\n AND state = 'ringing'\n WHERE id = $1${T}`, 1],
  ["tab between UPDATE and calls", R, `"UPDATE\\tcalls\\tSET\\tstate = 'ended' WHERE id = $1"`, 1],
  ["word split by a continued line", R, `${T}UPDATE calls SET sta\\\nte = 'ended' WHERE id = $1${T}`, 1],
  ["quoted column, tab", R, `${T}UPDATE calls SET room_sid = NULL,\\t"state" = 'ended' WHERE id = $1${T}`, 1],
  ["bracket in SET before state", R, `${T}UPDATE calls SET room_sid = COALESCE($2, (SELECT 'x')), state = 'ended' WHERE id = $1${T}`, 1],
  [") in an SQL string before state", R, `${T}UPDATE calls SET room_sid = ')', state = 'ended' WHERE id = $1${T}`, 1],
  ["continued INSERT outside", R, `${T}INSERT INTO \\\n calls (id) VALUES ($1) ON CONFLICT DO NOTHING${T}`, 1],
  ["\\t INSERT outside", R, `"INSERT INTO\\tcalls (id) VALUES ($1) ON CONFLICT DO NOTHING"`, 1],
  ["good in CTE with nested brackets", C, `${T}WITH a AS (UPDATE calls SET state = 'ended' WHERE (id = $1) AND (state = 'accepted') RETURNING id) SELECT 1${T}`, 0],
  ["good template condition", C, `${T}UPDATE calls SET state = 'ended' WHERE id = $1 \${x ? "AND kind = 'friend'" : ""} AND state = 'accepted'${T}`, 0],
];

const count = (scan: typeof newScan, sources: Map<string, string>) =>
  scan(sources).filter(({ rule }) => rule.startsWith("S0-12")).length;

console.log("production old/new:", count(oldScan as typeof newScan, production()), count(newScan, production()));
for (const [label, file, literal, wanted] of samples) {
  const sources = production();
  sources.set(file, `${sources.get(file)!}\nasync function rogue(db, x) { await db.query(${literal}); }\n`);
  const [before, after] = [count(oldScan as typeof newScan, sources), count(newScan, sources)];
  const note = after === wanted ? "ok" : after < before ? "WEAKER" : "differs";
  console.log(`${note.padEnd(8)} old ${before} new ${after} wanted ${wanted}  ${label}`);
}
