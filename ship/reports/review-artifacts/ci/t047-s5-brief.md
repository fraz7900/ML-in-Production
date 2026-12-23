# T-047 S5: the rest of the tests that depend on a fast machine

T-047 makes server tests that fail on a busy computer steady, without making them blind. S1 to S4 are built. One false failure stops a merge; one blind test lets a real fault through; weigh both equally. Test code only, except point 4.

- **Base:** new branch `agent/T-047-s5-steady-tests` from `b4519a2f` (S4), and first take in `8fc93ab2` (S3 after its last pass) as an ordinary merge, no rewriting. Expect conflicts in `join-removal.test.ts` and `pr139-r3-repro.test.ts`: both changes must stay; say in the text how you solved each. The branches of S3 and S4 themselves are not touched.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/ci/`: `t047-s3-brief.md`, `t047-s3-fix2-brief.md`, `pr-t047-s3-body.md`, `pr-t047-s4-body.md`; the findings in `data/reviews/t047*.json`: F-T-047-183, 186, 201, 202, 221 to 225, 261 to 263; D-436, D-441 in `ship/decisions.md`.

## One idea for most points
Many of these tests hold a lock, look into the database whether the server waits, and let go after a time. If the LOOK comes late, the round proves nothing: neither that the server is right nor that it is wrong. So: **a round whose look came too late is not judged but repeated** (a fresh call, a fresh child), at most three times; after that a clear message "this computer was too slow to try it", red. How late is too late is computed from the limits of that test and stands beside them, not guessed.

1. A small helper for that, with a test of its own (a late round is repeated; a wrong server is red in the first round that was in time; three late rounds end with the message). Use it for **201, 261, 183, 202, 221** and the second point of 225. With each old fault in place the test must be red, also when the look is late in the first round.
2. **262:** a limit of 0 means "no limit" in Postgres: the checks of `recording-pool.ts` ask for more than 0 too. **222:** the budget helper's room above the budget notices a slack of 250 ms again, without a time that a slow computer breaks (the limit that the server sets, as in S3).
3. **224:** a startup child that was killed says so: signal, and whether "up" was seen.
4. **223:** connecting: `test-db.ts` waits up to 5 s for a connection, and the third connection that every suite opens in `migrate` too. The product constant `POOL_CHECKOUT_TIMEOUT_MS` keeps its value: the test passes its own.
5. **186:** `backend.test.ts:1986`, `consent-v3-routes.test.ts:323`, `consent-era.test.ts:159`: the same question for each: what if the computer stands still for a second right there?
6. **263, 225:** the sentences in the two texts that were wrong or missing go into YOUR text ("corrections to S3 and S4"); the old texts stay.

## Limits
- About 280 lines without the merge; past 330 tell me at that moment (point 5 is then its own branch). No existing check becomes weaker. No package, no migration, nothing in `packages/shared/**`.
- **Each old fault still turns its test red:** a table (test, fault, in time, late). Vitest 5 keeps transformed code on disk even with `--no-cache`: runs with deliberate faults need `--fsModuleCache=false`, or an earlier fault runs silently.
- Checks: single files (at most 2 workers), typecheck, lint, `bash scripts/check.sh`. **Ask me before** the ten rounds under load (at most 4 busy processes) and before a full suite: the user may be testing two real phones on this computer (`pgrep -af phone-call-test`), and then nothing heavy runs.
- WIP commits local, push once, no pull request; text `data/pr-t047-s5-body.md`.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command is reported with its code, never worked around; nobody uses `dcg allow-once`. Scratch only in `data/t047s5/` at the root of your folder, cleaned at the end with `agent-scratch-clean`. No fetch, no install. Nobody pushes to `main`, force-pushes or deletes a branch.
- First your plan in at most ten lines (the merge, the helper, what "too late" is for two of the tests), then STOP until I answer.
