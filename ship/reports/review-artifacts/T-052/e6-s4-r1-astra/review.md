# Astra review of T-052 E6 part 2 S4

**FAIL** at fada9b4e725cb9d490c8f169477f31b415619ee1 against e154f96b9ea280a0b72c0dc56bebda8e5815f3e8. See result.json for the three findings. F-T-052-1340 gates.

## Evidence and replay

All paths below are relative to data/t052-s4-a/ except project commands. Use the scripts from the worktree root in a fresh evidence directory layout or give each rerun a fresh literal log name. The logs here are originals. Scripts select the assigned local test database. The map guard creates its own sibling. Both databases were left in place. The standard suite harness cleans up each temporary schema.

- From projects/yaarian/packages/shared, npm run build passed (stale dist, build.log). From projects/yaarian, npm run typecheck and npm run lint passed (typecheck.log, lint.log).
- bash data/t052-s4-a/checks.sh ran the requested paths, 102 files, 1,482 passed, 3 skipped, 701.32 seconds. Lock scan 73 sites, zero violations. Longest measured step in the large case 20 ms. See checks.log.
- bash data/t052-s4-a/review.sh ran 12 extra cases, 6 passed, 6 assertion failures (review.log). The pre-transform in review.config.mjs inserts review.inc immediately before the existing no-caller test to share its fixture. The review mode leaves all production modules unchanged. To port a test, insert the relevant cases with their helpers at that point. The clock cases need lines 1–57 of review.inc. The runner's source positions refer to the expanded test module.
- bash data/t052-s4-a/faults.sh and bash data/t052-s4-a/extra.sh ran filtered tests serially on in-memory module changes. A LOADED line gives the variant, module path and SHA-256 of transformed module text before the log marker. The scripts continue on failures so read the individual logs. No timeouts were counted. The unmatched first suspension transform in barred.log ran no tests and is excluded. Its replacement is barredAgain.log.
- git diff --check passed. Detached head verified. The pre-existing untracked zz-debug.test.ts is untouched.

## Answers to the brief

1. The unchanged due expression requires the earliest permanent end strictly before the line and at least 48 hours before the statement time. A bar alone is excluded. Both sides and all batch and final statements select by friendship ID. An additional test gave the same two accounts a new active friendship and verified its rows including xmin were unchanged. The line moving forward across an initially ineligible pair is covered by the first question. A clock moving backward across the threshold is **F-T-052-1340**. The reproducer deletes an account via the API, ages it 49 hours and sets the line 48 hours behind. A schema-local stable timestamp function applies a two-hour offset only on the step connection after a specified statement. It verifies the shift against pg_catalog. No host clock or production SQL was changed.

2. The first four JSON pairs in review.log show three partial commits returning erased and one false nothing_left. After the owners delete, the remaining counts were 0 operations, 0 writers, 0 owners, 2 consents and 1 notice. All four left detectable work. No grant was demonstrated. Membership and active-status checks exclude ended pairs before consent use, including the second check after a key wait. A deleted barred account closes on lift. Block deletes consent for the removed friendship. The warm-up sweep rereads active accounts under shared keys and rejects removal. Notice joins require owners and notice and the job checks mutual live membership. Dispatch minting and push eligibility recheck the applicable state. Room checks consume eligibility and never create consent. Legacy PUTs and a real v2 receipt were refused after the end, including while S4 waited on a row. The head's higher era left erased generations at zero. Running the base era module in place of the head's left them alone at equal era but raised them to 1,1 on an era increase (oldStart.log). That recreates detectable work, no toggle, owner or original private value. This is a rollback compatibility observation about older code, outside this head's gate.

3. Injected exceptions after 22, 24 and 32 SQL boundaries for operation, writer and final transactions respectively, including loss of each commit answer. Precommit state matched the original rows and xmin. Work remained discoverable between batches, and replay after the final commit returned nothing_left. No process or connection was killed. Ordinary rollback is sound. F-T-052-1340 is a successful partial commit, independent of rollback. The work query found every clock case and retry finished when the clock recovered. A final check for leftover work before returning success, with rollback on leftovers, would address this without weakening due checks.

4. The step takes the era row FOR SHARE, ordered shared account keys, exclusive pair key, then batch rows or owners, consents, notice and friendship. Writer foreign keys restrict parent deletion and operations cascade only from a writer. The empty-writer check prevents an unbounded cascade. Account status changes conflict on account keys. Membership, other steps, reports and some call, room and delivery paths can wait on the pair. Notice uses its separate key and notice row, then plain reads. Chat erasure can contend on the friendship row. The higher-era barrier must acquire the era row before its exclusive tables. Equal-era startup reads without that row lock. I found no cycle introduced here. The step sets 250 ms per lock and a shared 1,000 ms transaction budget after checkout. Checkout can add 2,500 ms, with client expiry or rollback margins of 500 ms and no hard bound on server completion of COMMIT. The barrier has its own 5 s lock budget. Queued exclusive requests prevent routine reader overtaking, but repeated timeouts can starve a step. S4 supplies no scheduler or retry guarantee. F-T-052-1341 means the tests' second wait is not independently pinned to the expected sessions.

5. Migration 018 backfills both owners and creates them on every friendship insert. I found no supported path to an active ownerless friendship in a consistent migrated snapshot. A partial or manually damaged restore would break that invariant. With no owners, the new filter would skip legacy generation advancement. A still-valid same-process v2 receipt could then match an unchanged generation on an otherwise active row. A real restart replaces the volatile receipt key, and v3 also binds the era and requires an owner. Erased friendships fail membership checks first. No damaged restore was performed.

6. The five tables and nine friendship fields match the map. S1 checks a migrated schema against the map. The S4 comparison caught both an extra mapped consent column and an extra mapped table. Table rows deleted wholesale include any newly mapped fields on those rows. Batches have a separate key list and the final deletes rely on the first two list positions. The predicate works with f but fails with t (F-T-052-1342).

7. The supplied comparison of chat, friend list, consent, calls, reports, staff relationship and report views passed. T1 covers prechecks, refusal bodies and v3 reply hold. The step emits no event or push. Extra checks saw no notice event, push or sweep candidate and false push eligibility. Pair-key consumers such as reports and second blocks can still experience contention. No claim of indistinguishable timing under arbitrary load.

8. Each row below reports executed tests only. Every red has an AssertionError and a test count. File names are variant names plus .log.

| Variant | Observed |
|---|---|
| clockOnly, lineOnly, barredAgain | 1 failed each |
| writers | 2 failed including the mixed idle and busy writer case |
| noKey, noStamp (omitted generation reset), noWarm (work query) | 1 failed each |
| split, earlyCommit (consents before owners) | 2 failed each |
| noInitial, noEraFilter | 1 failed each |
| extraColumn, extraTable | 1 failed each |
| noRecheck (remove the final table deletes' due predicates) | 4 existing cases passed, extra late clock check failed |
| noGuard (neutralize empty-writer condition) | 1 passed, operations already removed first |
| noOpsWork (omit operations from work predicate) | 1 passed, foreign keys imply writers and owners also exist |
| oldStart (exact base era.ts, comparison only) | 1 failed on higher era |

## Limits

No full server suite, other workspace test suites, repo-wide check, live media, real backup restore, full older server boot, host clock change, actual crash or exhaustive contention and timing experiment. T1 and the standard suites cover more paths than the extra probes. I did not force every background path in both orders against the step. S6 wiring is intentionally absent and ERASING=all remains refused.

