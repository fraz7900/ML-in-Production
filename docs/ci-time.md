# Why the `yaarian` check takes 20 minutes, and how to shorten it

Design note, 2026-12-23, measured at main `8b8ba26e`. It decides nothing. "Billed" means minutes GitHub charges: each job is
[rounded up to a whole minute](https://docs.github.com/en/billing/reference/actions-runner-pricing).

## 1. Summary
- **Cause:** the repository became private (D-262). GitHub gives `ubuntu-latest`
  [4 cores in public and 2 in private repositories](https://docs.github.com/en/actions/reference/runners/github-hosted-runners).
  Vitest runs "cores minus 1" test files at once, so the backend suite went from three files at a time to **one**.
- **The tests mostly wait.** A full run here took 1,151 s and used about 400 s of processor time. One file at a time wastes the rest.
- **Recommendation:** run 4 files at once, then add path rules, then go to 6. A full run drops from about 21 to about 9, then
  about 7 billed minutes (estimates). An app-only pull request needs about 3, a docs or `tasks/**` one 1.
- **5 minutes for a full run is not reachable** on 2 cores by these steps.
- **Speed alone does not fit the allowance.** The last 7 days had 809 `yaarian` runs. After every step here such a week still
  costs about 7,000 minutes; the Free plan has [2,000 a month](https://docs.github.com/en/billing/reference/product-usage-included).
  The number of runs matters more than their length (section 6).

## 2. Where the time goes
| Run (UTC, Dec 23) | Started | Whole run | Backend suite | Files | Files at once (sum of file times / elapsed) |
|---|---|---|---|---|---|
| 51205198064, docs | 00:09 | 6.0 min | 256 s | 121 | 2.80 |
| 51207371360, docs | 00:22 | 17.6 min | 883 s | 128 | 0.96 |
| 51256959103, main | 05:31 | 19.8 min | 1,034 s | 139 | 0.96 |
| 51275167271 | 07:22 | 23.2 min | 1,215 s | 139 | 0.95 |

- D-262 puts the switch at "about 19:18 EST", which is 00:18 UTC. Single files did not get slower: `backend.test.ts` took 69 s
  before and 62 s after. The logs print no core count; the 4 and 2 come from GitHub's page and fit the last column.
- The worker rule is `Math.max(availableParallelism() - 1, 1)` in Vitest 5.1.2. The backend has no Vitest config that changes it.
- The rest of a run takes 154 to 176 s: `npm ci` 18-30, `npm audit signatures` 14-24, compose 22-28, typecheck 14-22,
  lint 6-11, app tests about 23, end-to-end 12-17.

**Full run here, limited to 2 cores and so 1 worker:** 1,151 s, 1,512 passed, 10 skipped
(7 in `webhook-stack.test.ts`, 3 in `consent-s2a-locks.test.ts`).

| Part | Seconds | Basis |
|---|---|---|
| Processor time: Node / Postgres / Redis and LiveKit | 237 / 144 / 18 | `time`, container counters (other agents included) |
| Database set-up (122 calls, 0.57 s each) | about 70 | measured set-up time x calls in the code |
| Waiting (locks, time-outs, the 2 s consent release) | about 750 | the remainder |

The slowest 10 of 139 files take 46 %; the longest, `consent-v3-dispatch-schedules.test.ts`, takes 91 s.
**Comparability:** here Postgres runs outside the 2-core limit, on GitHub inside it, and since the switch GitHub took 0.6 to 1.9
times our time on the processor-bound scan tests. So I also ran a sample on 1 core, as the pessimistic case.

## 3. What each fix brings
Sample A is every third file by length (46 files, 347 s one by one), sample B another third (47 files, 392 s).

| Measured | Elapsed | Result |
|---|---|---|
| A, 2 cores, 4 workers | 100 s | all pass |
| B, 2 cores, 4 workers | 116 s | all pass |
| A, 1 core, 4 workers | 130 s | 1 failed: `app.test.ts:47`, a child process with a 2.5 s limit |
| A, 2 cores, 6 workers | 74 s | 1 failed: `consent-ordering-migration.test.ts`, Vitest's default 5 s limit (1.2 s alone) |
| A, 2 cores, 6 workers, default limit 15 s | 77 s | all pass |

Both failures are time limits under load. I saw no data leaking between files. For a whole run this means:

| Fix | Waiting time | Billed, full run | Basis |
|---|---|---|---|
| **4 workers** | 21 -> 7.6-9.5 min | about 9 | scaled from the samples |
| **6 workers and shorter other steps** | -> 6-7.5 min | about 7 | scaled; 6 workers on 1 core not run |
| Template database per file | 10-15 s less | 0 or 1 less | set-up and drop 553 -> 61 ms; Postgres CPU 318 -> 41 ms |
| `fsync=off`, `synchronous_commit=off` | set-up: at most about 4 s less | 0 | only 0.14 s of a set-up is not CPU. Effect on the tests **not measured** |
| Cache for `npm ci` | none | 0 | already on, and it hits (`cache: npm`) |
| Two machines, half the files each | about 5 min | about 10 | estimate; the set-up is paid twice |

"Shorter other steps", about 40 s: start compose before `npm ci` so the images load meanwhile; run `npm audit signatures` only
when the lockfile changes, and always on main.

The template is not worth it now: files are separated by schema in one database, with leased lock-number blocks
(`test-db.ts:70-99`), and a database per file would make most of the 8 isolation tests in `test-db.test.ts` pointless.

## 4. Which checks a pull request needs
| Changed files | Runs | Billed |
|---|---|---|
| Nothing in `projects/yaarian/**` or `.github/**` (`tasks/**`, `docs/**`, Python) | the scope step only | 1 |
| In those two folders only `apps/mobile/**`, without its `package.json` | install, typecheck, lint, shared and app tests | about 3 |
| Anything else, or the scope step is unsure | everything | full |
| Push to main | **always everything** | full |

- **The names keep reporting.** Skip steps inside the one job, never the job or the workflow. A path-filtered workflow
  [stays pending](https://docs.github.com/en/pull-requests/how-tos/merge-and-close-pull-requests/troubleshooting-required-status-checks),
  and our merge script accepts only `SUCCESS`, so a skipped job blocks too (`ship_merge.py:115`).
- **Scope step:** check out with `fetch-depth: 2` and compare `HEAD^1` with `HEAD`. An error or an empty list means everything.
- **App tests stay on for backend changes:** they read backend and shared files (`twoPhoneRun.test.ts:198,217`,
  `consentContract.test.ts:13`). I found no backend or end-to-end test that reads `apps/mobile`.
- **What could slip through:** a future backend test that reads an app file, or a Yaarian test that reads a root file. Main catches it
  after the merge. Main must not use path rules: 18 of its 26 runs since the switch were cancelled by the next push, so a
  docs push could hide an untested backend change.
- **`check (3.11)`, `check (3.12)`:** path rules bring nothing: a job bills at least 1 minute. But 35 of 60 sampled jobs ran over
  60 s and bill 2. Caching the pre-commit tools (that step took 20 s) should bring most back to 1.

## 5. Slices
| Slice | Content | Size | Risk and proof |
|---|---|---|---|
| S1 | New `services/backend/vitest.config.ts`: 4 workers when `CI` is set, default limit 15 s. The two 2.5 s child limits in `app.test.ts` become 10 s | about 15 lines | A test whose only check is "ends within 5 s" gets weaker: the reviewer looks for these (14 files with database or child-process tests set no limit). Then three green CI runs in a row |
| S2 | Scope script with its own test cases; path rules; the shorter steps | about 80 lines, `.github/**`: **human merges** | A wrong skip. Cases: app only, docs only, mixed, lockfile, shared, workflow, rename out of the backend, empty list |
| S3 | 4 -> 6 workers | 1 line | Only after a week without a time-limit failure. Watch Postgres' 100 connections (peak not measured) |
| S4 | Cache the pre-commit tools in `check.yml` | about 5 lines, **human merges** | A stale cache: use the hash of the pre-commit config as its key |

S1 comes first and is worth doing alone. I set the worker count with `VITEST_MAX_WORKERS`, not with a config file.
**No test lost:** save Vitest's JSON report before and after, and compare the sets of file, test name and status. They must be equal
(baseline here: 139 files, 1,522 tests, 10 skipped). In S1, no `expect` line may change.
**Isolation holds:** `test-db.test.ts` stays untouched and green, and one extra run uses a shuffled file order.

## 6. Cost of a week like this one
7 days to Dec 23: 809 `yaarian` runs (385 full, 203 main, 138 app only, 83 neither; 155 cancelled) and 909 `check` runs, priced
as if private all week ($0.006 a minute).

| | `yaarian` | `check` | Total minutes | Price without an allowance |
|---|---|---|---|---|
| Today | 14,300 | 2,900 | 17,200 | $103 |
| S1 | 6,400 | 2,900 | 9,300 | $56 |
| S1 and S2's path rules | 5,000 | 2,900 | 7,900 | $47 |
| S1 to S3 | 4,000 | 2,900 | 7,000 | $42 |
| S1 to S3 with half the runs | 2,000 | 1,500 | 3,500 | $21 |

S4 would save up to about 1,100 more. In the 7 hours since the switch about 1,770 minutes went. There were 3.0 runs per branch
(606 runs, 202 branches), so one push per review round, as D-308 already asks, is the largest saving still open.

**Question for the human (with D-308):** which monthly spending limit? S1 to S3 at this pace needs about $170 a month beyond the
allowance, half the runs about $80. Without a limit, checks stop again within days.

## 7. What must not be done, although it is fast
1. Shorten or fake the real waits. They prove the 2 s consent release, lock limits and deadlines (`consent-v3-routes.test.ts:68,132`).
2. Set `YAARIAN_DB_TESTS=0`, retry failed tests, or move slow files to a nightly run. Each hides a race.
3. Turn off file isolation (`isolate: false`). It saves about 14 s and lets files share module state and spies.
4. Raise upper time bounds inside `expect` to fit more workers. Only hang limits may grow.
5. Filter the workflow by path, skip the job, or treat "skipped" as green in the merge script.

## 8. Not verified
No fix ran on GitHub, because no checks start. The full suite was not run with 4 or 6 workers: the samples cover 93 of 139 files.
Path classes use each branch's final file list. The billing page and the plan were not visible to me.
