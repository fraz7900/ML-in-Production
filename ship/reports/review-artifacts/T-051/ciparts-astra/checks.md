# PR 279 review evidence

The diff from 3723f030c to 608845a38 changes only .github/workflows/yaarian.yml (+87, -7). PyYAML parsed the jobs and git diff --check was clean. I checked jobs.json for the head SHA and each step's conclusion, then read the raw run 52852738443 logs. All six jobs passed on attempt 1.

| Job | Time / limit (s) | Evidence |
|---|---:|---|
| static | 126 / 720 | Signatures, workspace guard, all three typechecks, lint, shared 11 files and 686 passed, mobile 293 suites and 4,282 passed with 10 todo |
| backend (1) | 253 / 1200 | 102 files, 1,537 passed and 8 skipped |
| backend (2) | 380 / 1200 | 102 files, 1,492 passed |
| backend (3) | 349 / 1200 | 102 files, 1,380 passed and 3 skipped |
| e2e | 102 / 600 | Unchanged five-script chain including 8 practice and 6 deletion Jest tests |
| yaarian | 2 / 300 | Job 163617600102 received three success values and ran only the check |

Elapsed time from first job start to gate end was 392 seconds versus the supplied historical 14–21 minutes. The slowest backend job took 1.50 times the fastest. Even doubling the measured times fits all limits. One run cannot measure tail latency.

The root typecheck builds shared first. The old test:m1 build and workspace traversal become an explicit build before the shared/mobile pair and one before backend tests on each runner. The e2e script still builds shared before scripts/tsconfig.json and the five tsx commands. No static suite needs the Compose stack. Backend and e2e each start a separate media stack with --wait. The DB helper creates the database as needed, migrates isolated schemas and skips only on explicit YAARIAN_DB_TESTS=0. I found no dependency on another test file's setup. The seven webhook-stack opt-in skips, one build.test.ts unshare probe and three consent-s2a-locks runIf cases explain all 11 skips. The backend total is 305 passed files plus one skipped file, 4,409 passed tests plus 11 skipped.

The pre-existing ignored services/backend/data directory added 561 test copies to plain local discovery. I left those files in place. From projects/yaarian/services/backend I used `flock -w 7000 /tmp/yaarian-tests-b.lock npx --no-install vitest list --filesOnly --exclude 'data/**'` and its --shard=i/n variants. The unsharded list equalled git ls-files '*.test.ts'. The combined counts for each of 2, 3 and 4 shards matched that list with multiplicity one (153/153, 102/102/102, 77/77/76/76). Each of the three production lists had zero differences from its own raw job log. Vitest partitions the sorted hashes of relative paths before timing-based sorting. Keep matrix indices contiguous from 1 through N. strategy.job-total supplies N.

The trigger, concurrency group, job name and contents-only read permissions are unchanged. There is no other yaarian job in workflows. The gate has no checkout, uses always() and directly needs all three jobs. A future job needs explicit inclusion. A future step-level skip can still leave a job successful. Whole-run cancellation before scheduling can leave a run without a completed gate. A superseding PR push has its own run. I did not change or query the live ruleset.

The three action pins, persist-credentials false, cache key inputs and npm ci --ignore-scripts are preserved. No PR text is substituted in shell commands. The four stack jobs each ran always() cleanup and uploaded distinct artifacts. I saw no private user data or exposed credentials in the supplied job logs. The Compose artifact contents were not supplied.

Shell semantics and needs context are described in [GitHub workflow syntax](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#jobsjob_idstepsshell) and [contexts](https://docs.github.com/en/actions/reference/workflows-and-actions/contexts#needs-context). [Cancellation](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-cancellation) rechecks running jobs. The matrix cancellation fixture is based on [discussion 211624](https://github.com/orgs/community/discussions/211624). It does not demonstrate that this Ubuntu run experienced that service issue.
