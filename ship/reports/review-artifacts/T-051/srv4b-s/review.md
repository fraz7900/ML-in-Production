# T-051 srv4b · Astra S · PR #213 · PASS

Reviewed 118a42a4193a3aeaa2e86473b58448aff9ef91bf through a047413ee6df01e18464124d84fb4ae6797edd95. Three new MINOR findings in findings.json, all in tests. No gate failures.

The post-ping guard in app.ts:405 is a runtime change from main already present at 118a42a4. Once preClose sets closing, a resumed hook returns before scheduling. A plain close while the ping is pending queues behind the hook. In that path the intervals can start and onClose clears them. Removing the guard gave three observed interval starts in both 591 and 602. The remaining app.ts delta is comments. The lock-sites.ts delta since 118a42a4 changes only the note.

The patch from b7ad045f to 495b8c44 matches 618fed9a to 924ff86e. The reciprocal patches match too. The first merge imports the phone environment and wait changes, friendship answer check and practice test client from #212. The 495b8c44 and 964d5afd trees match, as do 924ff86e and e2068090. The final commit changes two test files. See merge.log.

## Prior findings

| F-T-051 | Assessment and independent evidence |
|---|---|
| 601 | Fixed for both failing jobs and connected clients. Swallowing the rejection failed both cases (report.log). See 661 for the unused pool. |
| 602 | Fixed. The ping resumes through promise microtasks with no I/O before the guard and starts. One setImmediate saw both a deliberately started small cleaner and, separately, the missing guard (oneJob.log, late.log). |
| 603 | Fixed. The two jobs use maintenancePool and serialize their own work. auth/replace.ts calls closeAccount, closeRow sets closed_at and endedForGoodAtSql includes either party's closed_at. The chats loop selects due friendships without requiring an erasure row. |
| 610 | Fixed. Suppressing clearInterval(ringTimer) left one live timer and failed the assertion (ring.log). The 200 ms pause is inside the held ping, well below the 10 s hook timeout. _destroyed is private to Node and worked on 24.21.0. |
| 611 | Fixed. With 8 s added to actual child startup under load, 571 passed in 14.899 and 14.950 s (slow.log). |
| 612 | Fixed. Omitting abort failed both 571 cases. Waiting on a live child after a failed kill failed 612 at the 5 s race, which begins at the kill attempt. Its finally uses the original kill and waits for close (abort.log, wait.log). |
| 613 | Fixed. The quoted comment marker followed by a real DELETE produced the conditional note in the passing lock-sites suite. |
| 620 | Fixed. The plain-close case observed new intervals after release and no live interval on completion under CPU contention (busy.log). |
| 621 | Fixed. The outer 45 s includes 20 s startup, up to 5 s prior work and 12 s observation, leaving about 8 s for overhead and cleanup. |
| 622 | Fixed. Removing case insensitivity failed both new spellings in each of three read-only files (case.log). |
| 640 | Fixed. A new case set constructor and the next confirmed it was absent (env.log). |
| 650 | Fixed for asynchronous startup failure. A throw before the ping surfaced in 602 and 610 within 1.1 s each. The next J5a case passed (early.log). See 660 for synchronous setup. |
| 670 | Fixed for current fixture sizes. Forcing suffix 0249_- passed 714 and 740 (suffix.log). Only the counter contributes digits, within DisplayHandle's four-digit cap here. |

## Runs

| Check | Result |
|---|---|
| One Vitest worker, --no-fsModuleCache, local Postgres and Redis | 155/155 across app 13, index-shutdown 7, j5a-together 5, lock-sites 70, k3k-repro 49 and k3l-fresh 11 (baseline.log) |
| Phone gaps via node --import tsx | 13/13 outside sandbox with stand-in Docker (phone-local.log). Earlier sandbox attempts failed including the abstract socket guard. With two additional environment cases 15/15. |
| Two busy processes and tests pinned to CPUs 2 and 3 | 8/8 timing cases plus 2/2 delayed starts. Both loads ended. |
| npm run typecheck, tsc -p scripts/tsconfig.json, npm run lint, git diff --check | Passed |
| Full backend suite, end-to-end runs | Not run here. GitHub conclusion not looked at. |

Reproduce from projects/yaarian at this head in a clean review worktree with dependencies available, local services and this scratch folder. Run each command separately. The scripts temporarily change one file at a time and restore it in finally. Each mutation prints a unique marker. The sync observer also restores mocks, timers and the suite after recording the leak.

    export YAARIAN_TEST_DATABASE=yaarian_srv4bs_test YAARIAN_DB_TESTS=1 TMPDIR="$PWD/../../data/srv4b-s" TSX_DISABLE_CACHE=1
    python3 -B ../../data/srv4b-s/check.py load faults
    python3 -B ../../data/srv4b-s/extra.py

Before dropping yaarian_srv4bs_test by full name I observed zero suite schemas, leases and other connections. Verified the database was gone and the worktree clean. Scratch retained for copying.
