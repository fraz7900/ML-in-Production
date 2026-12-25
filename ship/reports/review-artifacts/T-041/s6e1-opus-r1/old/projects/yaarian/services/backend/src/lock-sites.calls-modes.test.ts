// T-029 S2a0 (D-200 item 4): row-lock modes on `calls` in the lock-site scan (rule S0-8). A grant (mint, accept, join check,
// creation) takes the call row FOR UPDATE; a consent OFF takes the live calls FOR KEY SHARE (it waits for every grant and never
// for cleanRoom); cleanRoom's `lockCleanup` takes FOR NO KEY UPDATE (it conflicts with every grant and other cleanups, and with
// no OFF). FOR SHARE on calls would conflict with cleanRoom's NKU again, so it is rejected everywhere; NKU is allowed only in
// `lockCleanup` and KEY SHARE only in `lockLiveCalls`.
import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { s0Violations } from "./lock-sites.js";

const SRC = fileURLToPath(new URL(".", import.meta.url));
const production = () => new Map(readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((entry) => entry.endsWith(".ts") && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(entry))
  .map((entry) => [entry, readFileSync(`${SRC}${entry}`, "utf8")] as const));
const modes = (sources: Map<string, string>) => s0Violations(sources).filter(({ rule }) => rule.startsWith("S0-8"));

function mutate(file: string, from: string, to: string): Map<string, string> {
  const sources = production();
  const original = sources.get(file)!;
  const changed = original.replace(from, to);
  expect(changed, `${file} must contain ${from}`).not.toBe(original);
  return new Map(sources).set(file, changed);
}

const GRANT = `"SELECT * FROM calls WHERE id = $1 AND (NOT $2::boolean OR state IN ('ringing','accepted')) FOR UPDATE"`;
const CLEANUP = '"SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE"';
const LIVE = "ORDER BY id FOR KEY SHARE";

describe("S0-8: row-lock modes on calls", () => {
  it("the real sources pass: grants FOR UPDATE, lockCleanup NKU, lockLiveCalls KEY SHARE", () => {
    const sources = production();
    expect(sources.get("rooms/media.ts")).toContain(CLEANUP);
    expect(modes(sources)).toEqual([]);
  });

  it("rejects FOR SHARE on calls (the live-call lock back to FOR SHARE would wait for cleanRoom again)", () => {
    expect(modes(mutate("consent/off.ts", LIVE, "ORDER BY id FOR SHARE"))).not.toEqual([]);
  });

  it("rejects FOR SHARE on calls anywhere else too", () => {
    expect(modes(mutate("calls/routes.ts", GRANT, GRANT.replace("FOR UPDATE", "FOR SHARE")))).not.toEqual([]);
  });

  it("rejects FOR NO KEY UPDATE on calls outside lockCleanup (a grant that took NKU would not wait for cleanRoom)", () => {
    expect(modes(mutate("calls/routes.ts", GRANT, GRANT.replace("FOR UPDATE", "FOR NO KEY UPDATE")))).not.toEqual([]);
  });

  it("rejects FOR KEY SHARE on calls outside lockLiveCalls (a grant that took KEY SHARE would not exclude an OFF)", () => {
    expect(modes(mutate("calls/routes.ts", GRANT, GRANT.replace("FOR UPDATE", "FOR KEY SHARE")))).not.toEqual([]);
  });
});
