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

  it("rejects disappearing known S3b UPDATE (the list must stay exact)", () => {
    const changed = mutated("calls/routes.ts", (text) =>
      text.replace("UPDATE calls SET state = 'ended' WHERE id = $1", "UPDATE calls SET state = 'ended' WHERE id = $1 AND state = 'accepted'"));
    expect(s012(changed).map(({ rule }) => rule)).toEqual(expect.arrayContaining([expect.stringMatching(/^S0-12b/)]));
  });
});
