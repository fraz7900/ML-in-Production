# Last correction of S6b2 (question 85), after the narrow pass: the guide and two tests

**Do not start before the orchestrator says go.** No product code changes: `git diff` over `src` may show `report.test.ts` only.

| Slice | Branch | Head now | Newest reviews |
|---|---|---|---|
| S6b2a2 | `agent/T-052-s6b2a-tools` | `c81e1dad3c8651953a1650fff163722338a6f5f9` | Opus PASS (T-052.160), Astra FAIL (T-052.162) |
| S6b2b | `agent/T-052-s6b2b-switch` | `fc9b9c7d445d7008181e3271a36ba603330179a2` | Opus PASS (T-052.161), Astra PASS (T-052.163) |

Evidence: `ship/reports/review-artifacts/T-052/e6-s6b2-r3-astra/` and `e6-s6b2-r3-opus/` in the main checkout.

## In S6b2a2
1. **F-T-052-2070 (MAJOR; 2060 is the same).** The sentence "a turn takes at most 500 of a kind and has ten seconds" is not true (the orchestrator's brief gave it). True, by `loop.ts`, `queue.ts` and `all-queues.ts`: a turn takes up at most 500 pairs, requests or accounts of a kind, each pair with all its messages, consents and calls as far as the time goes; it works for about ten seconds, and what it has begun it finishes; a turn starts each minute, unless the one before is still running. So a big backlog can take several turns. Write it in that sense, short, and check every other sentence that speaks of a turn or a minute. No other number of rows is promised.
2. **F-T-052-2042 (MINOR).** In `acrossTheHour` the hour is set by one statement and `first` and `after` are worked out by a later one, by a later clock. A pause between them makes a correct report red. Take one time from the database first, and both the seeding and the two limits come from it.
3. **F-T-052-2071 (MINOR).** A run that is thrown away as "late" can hide a wrong report. What must hold on either side of the hour (all counts of one report agree with each other) is asserted for every run, also for one that is then tried again.

Red first where there is a red: a pause of 2.3 s right after the hour is set (point 2); `clock_timestamp()` for one count only with an observer that comes late (point 3), both by a vitest config in your scratch that changes the source while loading.

## In S6b2b, after merging S6b2a2 up
4. The same sentence at its second place (README about line 506).
5. **F-T-052-2072 (MINOR).** Step 3 of the restore: `status=erase_waits_for_clock reason=clock_ahead` comes only when step 2 said `waiting_for_clock=true`; with a younger backup the ordinary counts come. Say so in the sentence.
6. **F-T-052-2061 (MINOR).** Where the guide offers the staff command for keeping a report: it shows open reports only, so one that was closed before the backup has to be secured by a copy.

## Then
- Merge S6b2b up through the S7 stack (`agent/T-052-s7a-model`, `-s7b-world`, `-s7c-test`, `-s7-worlds`) **only when the orchestrator says so**: S7 is in review.
- Checks behind `flock -w 7000 /tmp/yaarian-tests-b.lock`, at most 2 workers: `report.test.ts` five times, the tests that read the guide, typecheck and lint at both heads. Not the whole suite: the orchestrator runs it.
- Commits with the usual trailer, no force, push both branches. Report: both full heads, added lines, the new sentences word for word, the reds and what turned them green.
