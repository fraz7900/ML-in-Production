## Also in this pull request: the lock scan and two own reads

**The scan (`lock-sites.ts`).** The two special advisory keys may be taken in one place each. The scan now reads that rule
in any letter case and with spaces around a cast, refuses the replacement key `(0, 0)` outside `auth/replace.ts` in the
shared mode too, and refuses every other exclusive two-int key outside `lockPairKeys`, the call key and the notice key of
`db.ts`. Session-level locks are read in any letter case as well (S0-5). Shared account keys stay allowed, and the
production code passes unchanged. The spellings it does not see are named in the comment above the patterns.

**Own reads during a replacement.** `GET /v1/me/profile` and `GET /v1/me/call-settings` could answer 500 when the account
was closed between the sign-in check and the read. Both now answer 401 `unauthorized`, as the next request of that sign-in
does. Only active rows are read, so the internal handle of a closed account never reaches a reply. The second of the two
is in `consent/routes.ts`, which is a **critical path** of its own beside `auth/**`.

**Contract.** The branch takes in three corrections of one comment in `packages/shared/src/auth.ts` (two commits: when an unused account is replaced without a question and how long the value is kept; the order in which a registration is
judged). No schema or behaviour of the contract changes.

**Tests.** New: one table of spellings, refused and allowed, in `lock-sites.pstatic-s5d2.test.ts` (with the media send
fence in another letter case), and one test in `replace.test.ts` that replaces the account between the sign-in check and
each of the two reads. No existing test is changed or removed. Each new rule was broken once on purpose and turned a test
red.

**Checks.** Targeted files of the backend (scan, replacement, account lines, sessions, created-at privacy, read limits and
the profile and registration tests of `backend.test.ts`), typecheck, lint and `bash scripts/check.sh` pass.

**Full backend suite, run 1** (`4dbb3157`, `--maxWorkers=4`, test and hook timeout 15000 ms, 524 s): **red**. 1603 tests
passed, 5 failed in 4 files, 10 skipped. The load average before it was not recorded; just after it, it was 9.17, 8.10,
6.55 (1, 5, 15 minutes).

| Failed test | How it failed |
|---|---|
| `join-check.test.ts`: postcommit cleanup cannot hold up a committed denial indefinitely | state not as expected (an 800 ms test, known to fail on a busy computer) |
| `consent-migration.test.ts`: preserves every old column and starts old mutual friendships unconfirmed | timed out at 15000 ms |
| `pr139-r2-repro.test.ts`: 1141, successive lock waits | got `startup_failed` |
| `pr139-r3-repro.test.ts`: 1141, three consent writers holding the era row in turn | got `startup_failed` |
| `pr139-r3-repro.test.ts`: 1401, an exclusive lock on `consent_era` during the first read | got `startup_failed` |

**The four files alone**, one at a time, same commit, `--maxWorkers=1`, same timeouts, each once:

| File | Result | Load average before (1, 5, 15 min) |
|---|---|---|
| `join-check.test.ts` | 42 of 42 passed | 8.38, 8.00, 6.55 |
| `consent-migration.test.ts` | 1 of 1 passed | 6.78, 7.67, 6.48 |
| `pr139-r2-repro.test.ts` | 2 of 2 passed | 6.78, 7.67, 6.48 |
| `pr139-r3-repro.test.ts` | 4 of 4 passed | 5.58, 7.36, 6.40 |

**Full backend suite, run 2** (`4dbb3157`, `--maxWorkers=3`, same timeouts, 396 s): **green**. 1608 tests passed, 10
skipped, none failed; 140 files passed and 1 was skipped. Load average before it 4.92, 6.85, 6.29; after it 4.00, 4.90,
5.60 (16 cores).

**Open points.**
- The older rule S0-1 takes the first function with a shared account key for the key function, so such a key written in a
  file that sorts before `db.ts` trips it. Left as it is.
- The room-token precheck (`rooms/mint-precheck.ts`) would answer 403 `suspended`, not 401, to an account closed between
  the sign-in check and its read. Read in the code, not tried. It is not a server error; calls are off.
