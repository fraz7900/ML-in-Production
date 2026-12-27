# J5 S review

Head `b7ad045f8461a63cf2d5a1bc76cc241a73854a31` against main `5327c9ca7263bcb29bbaa4c9c1f5277793e410fe`. Six PASS. Copy the six JSONs, scripts, logs, marks, diffs, TSVs, server-scan.ts and the two probe tests below. The archived sources, dependency copy, Jest cache and temporary Git objects can be regenerated.

## Replay from the detached root

Use fresh scratch with scripts and probes saved separately. `python3 data/j5-s/setup.py` archives the exact tree and main migrations, copies installed modules without links and builds shared there. The two probes live below `data/j5-s/HEAD/projects/yaarian/services/backend`. Put `src/review-s.test.ts` there. `old.py` generates `old/src/late.test.ts`. Use Node 24, local Postgres and Redis, one command at a time.

```sh
python3 data/j5-s/trees.py
git show e13b55f1:projects/yaarian/services/backend/src/lock-sites.ts > data/j5-s/server-scan.ts
node data/j5-s/scan.mjs
python3 data/j5-s/run.py baseline src/j5a-together.test.ts src/lock-sites.test.ts src/safety/erase/app-wiring.test.ts src/safety/erase/reports-by-line.test.ts src/staff/k3p-notice.test.ts src/staff/k3o-once.test.ts src/staff/k3n-repro.test.ts
python3 data/j5-s/run.py faults
python3 data/j5-s/old.py
python3 data/j5-s/run.py timing src/review-s.test.ts old/src/late.test.ts src/staff/k3d1-repro.test.ts src/notice-log.test.ts src/friend-request-answer.test.ts --reporter=verbose
python3 data/j5-s/run.py finish
git status --short
cd data/j5-s/HEAD/projects/yaarian; export TMPDIR="$PWD/../../.." YAARIAN_TEST_DATABASE=yaarian_j5s_test YAARIAN_DB_TESTS=1 DEPLOY_ENV=test; cd apps/mobile; node ../../node_modules/jest/bin/jest.js --moduleNameMapper='{"^@yaarian/shared$":"<rootDir>/../../packages/shared/dist/index.js"}' --no-cache --runInBand --runTestsByPath __tests__/{a7dFixes,unknownFields,lookWalkDark,practiceRequestsSwitch,signedInAppPractice,bio,invitationCode,a7p2AcceptedQuestion}.test.ts
```

Baseline 91 passed. Three marked faults with filesystem module cache disabled failed individually at j5a-together.test.ts lines 126, 164 and 152. Each restored file matched HEAD and each git status was empty. Join log 7 passed before adding the stronger zero-timer assertion. Timing log 41 passed and only that assertion failed on both trees (591). Old tests also matched Vitest path filters. App2 log 367 passed after mapping shared to its compiled workspace path. The initial copy under node_modules skipped Jest transformation and ran zero tests.

## What joined

- trees.py stores every merge-tree delta and file attribution by blob and mode. J5a resolved README, app, logging and adjusted lock-sites plus its test. b2aaecb8 added only the integration test. J5b, step 1 and app match Git exactly. The three additional composite files join image entries, startup errors and report cutoff plus conditional preservation (check-image.ts, index.ts, safety/routes.ts).
- 5406ee07 is in J5b. acbbdab6 equals fdbfc5f8 in full. J5b equals 7963f572 equals 75dd7ff0, explaining all 24 paths against the automatic squash merge. Step 3 takes main's threat model, compose and Privacy. Only Critical paths differs from main's PROJECT.md, adding talk. Staff matches aff002ca, backend matches J5b, shared matches 4967cfd0. Only a7dFixes differs from c137fb0e in mobile. close-account.ts:90 copies status, code and logCode from an HttpError and clears commit. Seven other dynamic expressions remain and pair equality is checked.
- Staff takes ascending account keys then writes status or signs out before closure and ends requests. Report locks are separate. Small cleanup skips held hashes and invitations, retaining tombstones. Erasure reads account state without locking, deletes message batches then updates friendship separately. Migration 042 removes the message FK after evidence backfill. No reverse dependency found. Staff decisions use 2 s except known 765. Terminal clears screen then scrollback. Held rows, retry, deletion under suspension, successor, preserved evidence and both migration paths exercised.
- One-slot pool made progress with both jobs and must-end. Each releases between operations. A stalled query can still cost another pass its 2.5 s checkout and sustained saturation has no fairness guarantee. Off still advances the line. README separates F4, chat erasure after F7 and manual remaining contents. Both actual async close rejections tested independently. All 14 notice words checked with monotonic timing. Logs filter unknowns, identifiers and content. Staff audit rows and terminal views are distinct from process logs.
- Shared strict parsing and mobile known-field projection agree. Start, accept and practice UI switches stay false. Practice defaults off in both migration runs. Deployment must set invitations on and friend calls off. No full runs, device test, sustained load test or independent F7. Leave ERASING off pending F7.
