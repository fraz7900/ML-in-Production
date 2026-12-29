# T-052 E6 Astra delta review

## S6b2a2 c81e1dad3c8651953a1650fff163722338a6f5f9 — FAIL

- MAJOR F-T-052-2070 (new) README.md:484. One ordinary all tick took 601 calls, 601 messages and 601 consent operations from one pair in 927 ms. The same claim is inherited at README.md:506.
  Each queue lists up to 500 candidates. Chats, calls and consents list pairs, which can supply many batches. The other four queues list individual requests, profiles, friendships and accounts.
  Ten seconds is a shared work budget after the line and warning checks. A blocked line gave a 10.29 s tick. First steps can overrun. The minute timer skips overlaps.
  Remove the row ceiling, name the candidate units and qualify the budget.
- 2041 fixed. The preview covers the backlog. The 501-request test caught both truncation to 500 and an overcount of the single remaining request.
- MINOR 2042 not fixed. A 2.3 s pause before start correctly retried. The same pause after set but before sampling first broke both correct reports. Use the timestamps returned by the fixture updates.
- MINOR 2071 (new). A delayed observer discarded an inconsistent first preview of zero chats and one call. Check consistency on every try. Persistent moving clocks failed both tests.
- 2043 fixed. A check-only 39h cutoff now fails on the chat line at 40h.
- 2045 fixed. The clock and missing-line assertions match the guide's mode exception.

## S6b2b fc9b9c7d445d7008181e3271a36ba603330179a2 — PASS for this delta

- 2040 fixed. The staff terminal restored the lost mark before any server ran. ANALYZE, check, dry-run, go-on preview, --yes and dry-run preserved both reports and era 1.
  The compiled off server raised the era to 19 and cleared consent. The ordinary expired report went. The kept report and message stayed. Cleanup categories match app.ts.
- 2044 fixed. Forcing all to off, rejecting all and forcing off to chats failed the expected assertions. The hook changes the interval and prints the mode.
  The deployed smoke tests still miss a deployed-only refusal after configuration, as documented. The live startup proof uses development.
- MINOR 2072 (new) README.md:448. Before moving a 60h line, a 12h-old backup gave ordinary counts. Qualify after_go_on with clock_ahead.

## Verification

36/36 on the lower head, 70/70 on the upper head. Typecheck and lint passed. Probes at the upper head used the same relevant queue and report logic.
The restore used simulated rows in development. No physical backup or production deployment was tested.
Both assigned database names were absent after cleanup. Git status was clean.
Reproductions and assertion output are beside result.json. Copy scripts, package.json and probe sources into fresh data/t052-s6r3-a before replaying on these heads.
The probe run intentionally exits 1. See probes.log for the individual assertions.
