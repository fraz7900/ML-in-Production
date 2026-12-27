# K3o: small fix pass after the Astra review of K3n (T-053, T-055)

Astra at `1cc7b6c8716e29d4b235f00ee957aa18c46bd1b8`: T-053 FAIL (790, 791), T-055 PASS. Evidence: `k3n-s/` (`t053.json`, `t055.json`, `REPLAY.md`).
Branch `agent/T-053-k3o-once` from that head. Files: `services/backend/src/staff/**` only. This is the second round: nothing beside the table.

| Id | What must be true afterwards |
|---|---|
| F-T-053-790 (MAJOR) | After a lost answer to the closing, staff choose 4 again and type the same handle. Between two clearings of the screen each sentence of the notice stands once. The menu has already printed it on that screen, so `lostPhone` (`menu.ts` about 148) does not print it again; it still ends the notice there. This holds for every notice (also "A code was made."). |
| F-T-053-791 (MAJOR, test) | A test in which the FIRST INSERT of the invitation is refused by the database (a CHECK that is false, as in `k3n-s/refusal.probe.test.ts`): no invitation, no log line, "No code was made.", never "not known". It turns red with `old768b` from `k3n-s/new.mjs`. |
| F-T-053-793 (tests) | The 780 cases also ask for "Look the handle up again in Somebody lost their phone." once on every page (`ownHint` red). The 781 barred case also asks that "suspended or banned" is gone after Enter (`ownBan` red). |
| F-T-053-792 | "What is true now cannot be read." is itself a state. Say "What was true then could not be read. Look again before doing anything." (three places). |
| F-T-055-450 | "The person no longer has an account." is not true for good: the person can have a newer account. Say "That account was closed or deleted." (two places). My own mistake in the K3n brief. |

Older tests: you may change ONLY the words "The person no longer has an account" (k3j-repro 147, k3k-repro 476, k3l-fresh 267, k3m-sorting 92 and 94, decisions 148) to the new words. For a `not.toContain` with these words, use the words of that place. List old and new in `data/k3o/old-tests.md`.

Proof: first commit red tests (790 with a real COMMIT whose answer is lost, 450 and 792 from `k3n-s/more.probe.test.ts`; 791 and 793 are red only with the planted fault: say so), pushed; then the repair. Faults one by one, file cache off, each proven loaded: `old768b`, `ownHint`, `ownBan`, the old line 148 back in, both old sentences back. Update `sentences.md` in `data/k3o/`.
Own database `yaarian_k3o_test`, dropped by its full name. Run your new tests, the older files you changed, typecheck, lint. I run the whole staff suite.
