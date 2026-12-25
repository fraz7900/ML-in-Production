// T-041 S3a (D-292): lock-site scan rule S0-12 over calls/, rooms/, safety/, consent/.
// (a) INSERT INTO calls only in POST /V1/CALLS, always with ON CONFLICT DO NOTHING.
// (b) UPDATE calls SET state only in calls/, with a WHERE clause that names a state.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));

const s012 = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-12"));

describe("S0-12: calls INSERT and state UPDATE sites", () => {
  const mutated = (file: string, change: (text: string) => string) => {
    const sources = production();
    const original = sources.get(file)!;
    const updated = change(original);
    expect(updated).not.toBe(original);
    return new Map(sources).set(file, updated);
  };

  it("accepts the real sources", () => {
    expect(s012(production())).toEqual([]);
  });

  it("rejects INSERT INTO calls without ON CONFLICT DO NOTHING", () => {
    const changed = mutated("calls/routes.ts", (text) => text.replace("ON CONFLICT DO NOTHING RETURNING *", "RETURNING *"));
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(/^S0-12a/)]));
  });

  it("rejects INSERT INTO calls outside POST /V1/CALLS", () => {
    const changed = mutated("safety/routes.ts", (text) =>
      `${text}\nasync function rogue(db: { query: (sql: string) => unknown }) { await db.query("INSERT INTO calls (id) VALUES ('x') ON CONFLICT DO NOTHING"); }\n`);
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(/^S0-12a/)]));
  });

  it("rejects UPDATE calls SET state outside calls/", () => {
    const changed = mutated("safety/routes.ts", (text) =>
      `${text}\nasync function rogue(db: { query: (sql: string) => unknown }) { await db.query("UPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'accepted'"); }\n`);
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(/^S0-12b/)]));
  });

  it("rejects a new UPDATE calls SET state in calls/ whose WHERE does not name a state", () => {
    const changed = mutated("calls/routes.ts", (text) =>
      `${text}\nasync function rogue(db: { query: (sql: string) => unknown }) { await db.query("UPDATE calls SET state = 'ended' WHERE id = $1"); }\n`);
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(/^S0-12b/)]));
  });

  it("rejects dropping state predicate from finishCall UPDATE", () => {
    const changed = mutated("calls/routes.ts", (text) =>
      text.replace("UPDATE calls SET state = 'ended' WHERE id = $1 AND state = $2 RETURNING *", "UPDATE calls SET state = 'ended' WHERE id = $1 RETURNING *"));
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(/^S0-12b/)]));
  });

  it.each([
    ["safety/routes.ts", "UPDATE calls AS c SET state = 'ended' WHERE c.id = $1", "S0-12b"],
    ["safety/routes.ts", "UPDATE calls c SET state = 'ended' WHERE c.id = $1", "S0-12b"],
    ["calls/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1 RETURNING state", "S0-12b"],
    ["calls/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1 /* state = 'accepted' */", "S0-12b"],
  ])("F-T-041-405: rejects %s (%s)", (file, sql, prefix) => {
    const changed = mutated(file, (text) =>
      `${text}\nasync function rogue(db: { query: (sql: string) => unknown }) { await db.query("${sql}"); }\n`);
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(new RegExp(`^${prefix}`))]));
  });

  it("F-T-041-405: rejects DO NOTHING only inside an SQL comment in POST /V1/CALLS", () => {
    const changed = mutated("calls/routes.ts", (text) =>
      text.replace("ON CONFLICT DO NOTHING RETURNING *", "/* ON CONFLICT DO NOTHING */ RETURNING *"));
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(/^S0-12a/)]));
  });

  it("F-T-041-406: allows a room write in rooms/ that names state only in WHERE", () => {
    const changed = mutated("rooms/media.ts", (text) =>
      `${text}\nasync function helper(db: { query: (sql: string) => unknown }) { await db.query("UPDATE calls SET room_ready_at = NULL WHERE id = $1 AND state = 'accepted'"); }\n`);
    expect(s012(changed)).toEqual([]);
  });

  it("ignores missing known S3b UPDATEs when the source set does not contain calls/routes.ts", () => {
    const subset = production();
    subset.delete("calls/routes.ts");
    expect(s012(subset)).toEqual([]);
  });
});

describe("S0-12: forms the reviewers found (F-T-041-601, 602, 621, 622)", () => {
  const OUTSIDE = "S0-12b UPDATE calls SET state outside calls/";
  const NO_STATE = "S0-12b UPDATE calls SET state without state predicate in WHERE";
  const DUE = "WITH due AS (SELECT id FROM calls WHERE caller = $1)";
  const found = (file: string, sql: string) => {
    const sources = production();
    const rogue = `async function rogue(db: { query: (sql: string) => unknown }) { await db.query(\`${sql}\`); }`;
    sources.set(file, `${sources.get(file)!}\n${rogue}\n`);
    return s012(sources).map(({ rule }) => rule);
  };

  it.each([
    // 601 and 622: a WHERE in front of the UPDATE must not hide it, nor stand in for its own WHERE.
    ["safety/routes.ts", `${DUE} UPDATE calls SET state = 'ended' WHERE id IN (SELECT id FROM due)`, [OUTSIDE]],
    ["safety/routes.ts", `${DUE} UPDATE calls c SET state = 'ended' FROM due WHERE c.id = due.id`, [OUTSIDE]],
    ["rooms/media.ts", "WITH t AS (SELECT id FROM calls WHERE id = $1) UPDATE calls SET state = 'ended' FROM t WHERE calls.id = t.id", [OUTSIDE]],
    ["calls/routes.ts", `${DUE} UPDATE calls SET state = 'ended' WHERE id IN (SELECT id FROM due)`, [NO_STATE]],
    ["calls/routes.ts", "WITH due AS (SELECT id FROM calls WHERE state = 'accepted') UPDATE calls SET state = 'ended' WHERE id IN (SELECT id FROM due)", [NO_STATE]],
    // Two UPDATEs in one statement: both are looked at.
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'accepted' RETURNING id) UPDATE calls SET state = 'expired' WHERE id = $2", [NO_STATE]],
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1 RETURNING id) UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'", [NO_STATE]],
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'", [NO_STATE]],
    ["rooms/media.ts", "WITH a AS (UPDATE calls SET room_ready_at = NULL WHERE id = $1 RETURNING id) UPDATE calls SET state = 'ended' WHERE id = $2", [OUTSIDE]],
    // 602: the state is still found as a target anywhere in the SET list.
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULL, state = 'ended' WHERE id = $1", [OUTSIDE]],
    ["rooms/media.ts", "UPDATE calls SET state = CASE WHEN state = 'accepted' THEN 'ended' END WHERE id = $1", [OUTSIDE]],
    // 621: a comment ends at its line.
    ["safety/routes.ts", "-- end on block\nUPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'accepted'", [OUTSIDE]],
    ["safety/routes.ts", "-- old /*\nUPDATE calls SET state = 'ended' WHERE id = $1\n-- */", [OUTSIDE]],
    ["calls/routes.ts", "UPDATE calls SET state = 'ended' -- AND state = 'accepted'\n WHERE id = $1", [NO_STATE]],
    // 661: escaped white space and a continued line, as they are written inside a literal.
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULL,\\t state = 'ended' WHERE id = $1", [OUTSIDE]],
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULL,\\r state = 'ended' WHERE id = $1", [OUTSIDE]],
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULL,\\\n  state = 'ended' WHERE id = $1", [OUTSIDE]],
    // 643: a WHERE after the closing bracket of a CTE is not the WHERE of the UPDATE inside it.
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) SELECT id FROM calls WHERE state = 'accepted'", [NO_STATE]],
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1) UPDATE room_cleanup SET retry_at = now() WHERE state = 'x'", [NO_STATE]],
    // 1601: a second UPDATE's WHERE never stands in for the first one's, also without a bracket between them.
    ["calls/routes.ts", "${x ? \"UPDATE calls SET state = 'ended' WHERE id = $1\" : \"UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'\"} RETURNING *", [NO_STATE]],
    // 1621, 1622: a bracket or an apostrophe in dollar-quoted text, and escaped quotes, do not move the closing bracket.
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULLIF(room_ready_at, $$)$$), state = 'ended' WHERE id = $1", [OUTSIDE]],
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULLIF(room_ready_at, $x$)$x$), state = 'ended' WHERE id = $1", [OUTSIDE]],
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended', end_kind = $$it's$$ WHERE id = $1) SELECT id FROM calls WHERE state = 'accepted'", [NO_STATE]],
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = \\'ended\\' WHERE id = $1) SELECT id FROM calls WHERE state = \\'accepted\\'", [NO_STATE]],
    // `$${n}` is a numbered parameter, not the start of dollar-quoted text.
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $${n}) SELECT id FROM calls WHERE id = $${m} AND state = 'accepted'", [NO_STATE]],
    // 1602, 1623: an even number of backslashes before a line break is no continued line; an odd number is.
    ["rooms/media.ts", "-- old room \\\\\nUPDATE calls SET state = 'ended' WHERE id = $1", [OUTSIDE]],
    ["rooms/media.ts", "-- old room \\\\\nINSERT INTO calls SELECT * FROM pending_calls", ["S0-12a INSERT INTO calls outside POST /V1/CALLS"]],
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = NULL -- path \\\\\n , state = 'ended' WHERE id = $1", [OUTSIDE]],
    ["calls/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1 -- x \\\\\\\n AND state = 'ringing'", [NO_STATE]],
    // 1521: two quoted `$$` are two values, not the two ends of dollar-quoted text.
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1 AND room_sid <> '$$') SELECT * FROM calls WHERE room_sid <> '$$' AND state = 'accepted'", [NO_STATE]],
    // 1722: a backslash and an `n` written into the SQL end no comment.
    ["calls/routes.ts", "UPDATE calls SET state = 'ended' WHERE id = $1 -- a \\\\n AND state = 'ringing'", [NO_STATE]],
  ])("reports %s: %s", (file, sql, rules) => {
    expect(found(file, sql)).toEqual(rules);
  });

  it.each([
    ["calls/routes.ts", `${DUE} UPDATE calls SET state = 'ended' WHERE id IN (SELECT id FROM due) AND state = 'accepted'`],
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'accepted' RETURNING id) UPDATE calls SET state = 'expired' WHERE id = $2 AND state = 'ringing'"],
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = CASE WHEN state = 'accepted' THEN clock_timestamp() END WHERE id = $1"],
    ["rooms/media.ts", "-- never: UPDATE calls SET state = 'ended'\nUPDATE calls SET room_ready_at = NULL WHERE id = $1"],
    ["calls/routes.ts", "UPDATE calls SET state = 'expired' -- old calls only\n WHERE id = $1 AND state = 'ringing'"],
    // The line break written as an escape, as in a quoted SQL string.
    ["calls/routes.ts", "UPDATE calls SET state = 'expired' -- old calls only\\n WHERE id = $1 AND state = 'ringing'"],
    ["calls/routes.ts", "UPDATE calls SET state = 'ended' -- one; call\n WHERE id = $1 AND state = 'accepted'"],
    ["rooms/media.ts", "UPDATE calls SET room_ready_at = CASE\\t WHEN\\\n state = 'accepted' THEN clock_timestamp() END WHERE id = $1"],
    // Brackets inside the CTE, and one inside an SQL string, do not close it.
    ["calls/routes.ts", "WITH a AS (UPDATE calls SET state = 'ended' WHERE id IN (SELECT id FROM calls WHERE id = $1) AND state = 'accepted') SELECT 1"],
    ["calls/routes.ts", "UPDATE calls SET state = 'ended', end_kind = ')' WHERE id = $1 AND state = 'accepted'"],
  ])("passes %s: %s", (file, sql) => {
    expect(found(file, sql)).toEqual([]);
  });

  it("allows a line comment before ON CONFLICT DO NOTHING in POST /V1/CALLS (621)", () => {
    const sources = production();
    const original = sources.get("calls/routes.ts")!;
    const changed = original.replace("ON CONFLICT DO NOTHING RETURNING *", "-- one per pair\\n ON CONFLICT DO NOTHING RETURNING *");
    expect(changed).not.toBe(original);
    expect(s012(sources.set("calls/routes.ts", changed))).toEqual([]);
  });
});
