# T-051 J1: one version for the first outside test: app and server joined, and a real deletion from end to end

Everything for the first outside test (friends and chat; calls and practice switched off) was built in lines of its own, each reviewed. This slice joins them into ONE branch, tries it as a whole, and closes a few points that could only be closed here. You add no feature.

**Branch:** `agent/T-051-first-test-trunk` from `0a823f97` (server: decisions, deletion, safe text, own test database). Then, one after the other, each merge or group of picks a commit of its own with a message that names what was joined and how each conflict was solved:
1. `0351ca8b` (contract of the deletion) and `1c13d761` (the whole app line): plain, no conflict expected.
2. `af4b4985` (T-051 H12a, H15, H15b: "too old", limits of connections): conflicts in `config.ts` and `http.ts`; both sides stay in each.
3. **The image line `fdbfc5f8..422b2983`** (H1, H2, H1b, H1c, H1d, H1e) stands on the squashed `main`, so a merge would conflict in 40 files that it never touched. Take its own commits over with `git cherry-pick -x`, in their order. Known: `package.json` keeps the trunk's `test:e2e` line (with both practice runs) and gets the new lines beside it; `logging.ts` keeps both lists of words; `index.ts` keeps `invitation_setting_required` and gets the handler for a stop during the start; the README keeps both. `scripts/prune-runtime.mjs` comes along unused: it waits for the user's yes to be removed (D-508); you do not remove it.
4. `5d910d52` (two lines of compose) is NOT joined: it goes to `main` by itself.

**Show for each join** that nothing was lost: for every file that conflicted, the two sides and what stands there now; for the picks, that `git diff` of the image line's own files against `422b2983` holds only what the trunk needs.

**Points that belong here** (small commits, red test first):
- `DELETE /v1/account` onto the list of routes for an app that is too old (H12a); a test over all routes says which are open, with the staff and deletion routes looked at once more against `access.ts`.
- **F-T-052-162:** for up to 0.9 s after a deletion (as after a staff decision or a replacement) the other person's "End" of the running call answers 503, after a block 200. Find where, and make it the same answer if that is a few lines; else tell me what it would take.
- F-T-052-163 (a wrong key takes a foreground connection), 164 (README: going back behind migration 038), 165 (README's list for a suspended person), 166 (two facts for the erasing job, into migration 038's comment or the README), 167 (test: the limiter cannot be reached); `data/reviews/t052-e4-opus-r1.json`.
- F-T-052-191 (`t052-e9d-opus-r3.json`): the missing app test.
- F-T-051-171 to 174 (`t051-h1e-opus-r1.json`: versions in the image check, `tsx` in `.bin`, below `apps/`, README) and 143 to 145 (`t051-h15b-opus-r1.json`).
- F-T-052-96, 98, 99 (`t052-e2c-opus-r1.json`).
If all that passes 350 changed lines, cut: the join and the first two points first, the rest as `agent/T-051-j1b-points`.

**Try it as a whole:**
1. The full backend suite in your own database (`YAARIAN_TEST_DATABASE=yaarian_j1_test`, dropped by its full name at the end), the full app run (`--maxWorkers=4`), typecheck, lint, `check.sh`.
2. `test:e2e` with a NEW case, the app's own client and session against the real server: a deletion with its 200 and date; the answer cut off with the socket open, every other request 401, and the second try with the same 200 and the same date; the person's other phone gets 401; a suspended person and an app that is too old get the 200; after a 503 before anything happened the account lives; a friend, an open request and a running call look as after a block; a new registration on the same phone with a code, without the question about an old account; without a code 403.
3. The image: built from the trunk (docker exactly as allowed in `h1d-brief.md`, tag `yaarian-backend:first-test`), `check:image`, the end-to-end run against it, start and stop (now with H15b: how long does a stop take in the three cases of H1d's table?), and `INVITATION_REQUIRED` unsaid in `staging` stops the start.

The rules for commands and the way to finish are those of `T-053/k2c-brief.md`: files only with your write or edit tool, no heredoc, no `git checkout` of files (a conflict is solved with the edit tool), short single steps; deliberate faults for the new points, with proof that each has loaded. No package, no lockfile change except what the image line itself brings, no change in `packages/shared`. Push every step. Text `data/pr-t051-j1-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
Finish with: head, a table of what was joined at which commit, conflicts and how solved, results, what you are not sure of.

## Added on 2026-12-25 (after the review of K2c to K2e, all PASS)
Points for the second branch (`agent/T-051-j1b-points`), from `data/reviews/t053-k2c-opus-r1.json`, `t053-k2d-opus-r1.json`, `t053-k2e-opus-r1.json`: F-T-053-288 (the log word for a refused friend request), 289 and 301 (missing tests, each red with the reviewer's fault; the blank at `store.ts:16`), 316 (a test database's name ends in `_test` or names a slice, never `production` or `staging`). F-T-053-286 and 287 (differences in time that only a changed app could see) are known and stay.
