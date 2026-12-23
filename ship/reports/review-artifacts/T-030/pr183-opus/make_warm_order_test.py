"""F-T-030-2022: write consent-v3-mint-facts.test.ts plus one proposed case into a copy. Usage: make_warm_order_test.py <src> <dst>.

The case parks the mint after the FIRST statement that reads warm-up. A warm-up read placed before the snapshot then pairs an
old warmedUp=false with a newer mine=true; one snapshot never does.
"""
import sys

CASE = '''  it("proposed F-T-030-2022: a warm-up read before the toggles never goes out with newer toggles", async () => {
    const f = await friends();
    await suite.pool.query("UPDATE friendships SET warmed_up_at = NULL WHERE id = $1", [f.id]);
    const run = mint(f, f.a, sql => sql.includes("friendship_warmed"));
    try {
      await withinWatchdog(run.reached, "the mint did not reach its pause after the warm-up statement");
      await suite.pool.query("UPDATE friendships SET warmed_up_at = clock_timestamp() WHERE id = $1", [f.id]);
      await legacyOn(f, f.a);
      run.release();
      const { mine, warmedUp } = OrderedConsentOffer.parse(await withinWatchdog(run.offer, "the mint did not finish"));
      expect({ mine, warmedUp }).toEqual({ mine: false, warmedUp: false });
    } finally {
      await run.settle();
    }
  });

'''
ANCHOR = "  // Gate class 8 (docs/lessons.md Part D)"

with open(sys.argv[1]) as handle:
    text = handle.read()
assert text.count(ANCHOR) == 1
with open(sys.argv[2], "w") as handle:
    handle.write(text.replace(ANCHOR, CASE + ANCHOR))
