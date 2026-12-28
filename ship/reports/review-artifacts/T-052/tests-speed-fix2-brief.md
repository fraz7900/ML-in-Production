# Narrow pass (D-600): tests that go red only because the machine is slow

Round 2 (Opus) at `170d4a30f1fb111efec39d30fe9d11315b234200`: **FAIL**, T-052.132, one MAJOR. Everything of round 1 is closed. Evidence (read only): `tests-speed-r2-opus/`
(`result.json`, `plant.mjs` or the fault scripts there, `repair.mjs`: a repair the reviewer already tried in a copy). My own brief was the cause: I asked for a twin and did not say of whom.

Only `calls-keyed-lockcall.test.ts`, the test "V's v3 GET completes at its own commit". About ten lines; at most 25.

1. **F-T-052-1840 (MAJOR).** The idle request of a try asks for the pair whose row and whose mint F's side holds, so a wait for F's side can slow it as well. Let it ask for a pair of two other users, with whom F has nothing to do.
   The comparison of V's reply stays with the twin of V's own pair. Red for: `mintOnce`, `rowOnce`; still red for `waitFirst`, `waitTwice`, `rowAlways`, the lock on the mint's call; still green for the control and `slowSpell`.
2. **F-T-052-1841.** A V that was quick (under `SLOW_MS`) waited for nobody: then the test's own look at F came late, and the try is made again. Green for: `lateLook`, `latePark`. The two rules together: a try is thrown away only when V was
   quick, or when V and the idle request were both slow, and in both cases F's revoke ended with 503.
3. **F-T-052-1842.** The idle request has to be answered 200; a refused one says nothing about the machine.

The comment says these rules in plain words. F-T-052-1843 and 1844 go to the backlog, no change now.

**Proof:** the faults above against `170d4a30` and the new head, in a table; the file twenty times green; typecheck; lint. Work rules as before; scratch `data/t052-sp3/` at the top of your worktree; every vitest run with
`flock -w 1500 /tmp/yaarian-tests-a.lock` in front (only two test runs may go at once on this machine; it waits by itself; use the background if it may wait long; never delete the file). Database: yours, on port 5433.
Push to `agent/T-052-tests-speed`. **Finish with** the full head, the table, the changed lines, what you did not verify. No read-back.
