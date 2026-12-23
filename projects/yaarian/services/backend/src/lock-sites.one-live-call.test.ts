// T-041 S3a (D-292): lock-site scan rule S0-12 over calls/, rooms/, safety/, consent/.
// (a) INSERT INTO calls only in POST /V1/CALLS, always with ON CONFLICT DO NOTHING.
// (b) UPDATE calls SET state only in calls/, with a WHERE clause that names a state (except the exact known S3b list).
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
