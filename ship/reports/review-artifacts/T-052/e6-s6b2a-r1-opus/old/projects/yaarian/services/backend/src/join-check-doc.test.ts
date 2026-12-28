import { readFileSync } from "node:fs";

import { describe, expect, it } from "vitest";

// F-T-019-2322 / F-T-019-2323 (PR #143 round 1): the design document must say what D-188 and the code do for M1.

const doc = readFileSync(new URL("../docs/join-check.md", import.meta.url), "utf8");
const section = (from: string, to: string) => doc.slice(doc.indexOf(from), doc.indexOf(to));

describe("join-check.md under D-188", () => {
  it("does not call the sweep required outside development and test (section 4.5)", () => {
    expect(doc).not.toMatch(/LIVEKIT_SWEEP_ENABLED` \(required outside dev\/test/);
    expect(section("### 4.5", "### 4.6")).toMatch(/D-188[^]*off outside development and test[^]*post-M1/);
  });

  it("says exclusive is a deployment assertion that behaves like own_calls for rooms that are not calls (section 1)", () => {
    const note = section("**D-188 (M1", "- Accept only");
    expect(note).toMatch(/exclusive[^]*deployment assertion/);
    expect(note).toMatch(/not calls[^]*ignored[^]*count/);
    expect(note).toMatch(/orphan cleanup[^]*post-M1/);
  });
});
