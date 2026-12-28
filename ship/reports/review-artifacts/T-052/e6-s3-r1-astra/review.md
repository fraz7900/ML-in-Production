# Astra review of T-052 E6 S3

Head 8c3827630bce837a49372b9af74244a0473169e6 against ef0b726af9203f2bae7fdfe6f66ea7a8c257c91e. See result.json for the verdict. The diff adds 350 lines, 30 over the initial estimate. The extra test and upgrade fixture are in 8c382763. No interface, dependency, caller or switch changes.

## 2. Account usage

The lasting rank is the maximum of the stored value and the profile and request evidence. Any sender, including a held sender, contributes reached. A recipient contributes reached for a visible acceptance and answered for a visible decline while nonclosed. A held recipient, a pending, expired or cancelled incoming request, and a closed recipient's decline contribute nothing. Active and suspended have the same rank rules. On a later close, answered no longer counts, as with a retained decline. Reports count separately while kept. Moving this evidence from a request to the account doesn't change its creation date or line, so the filtered recent count stays equal for the same time window. Aging out at 30 days is independent of the erasure.

The unlocked read can omit someone only if the stored rank already covers that request. The stored mark cannot fall. Sender, recipient and held are immutable in production and closed accounts do not reopen. A changed status forces retry at the request lock. A profile save or another request can add evidence independently, which survives on its own or is saved by its own erasure. For selected accounts the update evaluates rank again under lock. Profile erasure uses the same expression on the old row. Registration sees the row or the mark in a single statement and closes conditionally on profile_set. Commit publishes marks and deletion together.

## 1 and 5. Reads and actions

The list filters before LIMIT. The plain snapshot and the locked read refuse a missing, unknown or invisible row identically. Session and input checks precede both. The action has no requests rate check. Creation has one before the pair check. The registration limit is separate. The account and pair keys precede the locked read. The accounts read is plain and now happens after that lock, so an account that went inactive during the key wait can now wait on the request row before refusal. When the row remains known, the inactive check still precedes the status conflict. A vanished row takes 404. There is no new account row lock here. The accepted friendship copies the opener and sends the existing push.

The usage query intentionally reads retained unknown rows. Creation expires a stale pending row to free the pair before inserting with a new ID. Discovery, profile visibility, line blocks and shown rely on connectedSql's unexpired pending predicate. This assumes that expiry before the line implies expiry on the clock. See probe.log for the clock reversal case.

## 3 and 4. Erasure and contention

Both candidate and DELETE require strict expiry before the line and at least 48 hours by statement time. A missing line yields no deletion. A failed final check rolls back the marks. Identity and status are checked under the row lock. No foreign key from the friendship or chat points to the request. Acceptance of a still-open request cannot race a normally due delete. A changed status or missing row gives try_again. A later request between the same two has a different ID.

The step takes no advisory key. It locks selected accounts in ID order with FOR NO KEY UPDATE NOWAIT, compatible with foreign-key KEY SHARE, then one request FOR UPDATE NOWAIT. Row conflicts fail immediately, the local lock timeout is 250 ms, and the transaction budget is 1 s after pool checkout. The sweep skips a locked request. Other writers may wait for the step. Migration 046 is an ordinary CREATE INDEX in its own transaction, which can wait for and block writes. S6 needs a cursor over expiry and id with wraparound, a way to select beyond the busy candidate, bounded retries and an independent late check. Repeating this step unchanged always chooses the oldest.

## 6 through 9

After three days down, advanceLine refuses a jump over 24 hours until operator intervention. The sweep persists expiry, notifying visible parties for still-known rows. A held recipient is excluded. The block, close, create and action paths check the returned known flag. Staff may pass an internal ID to the listener, which filters on reread. Already unknown requests generate no request update or expiry push. The app resyncs the list on reconnect. Events queued before crossing the cutoff have no delivery-time recheck.

scan2.log records in-memory mutations against the production scanner. plans.log uses the builder's fixture with the full sweep UPDATE and candidate selection. The original red assertions survive. The pair-wait test uses the real step with an erased result instead of direct SQL, and each test now starts without leftover requests. The old migration test keeps both waits and 204, with a fallback schema for erase_line only. The builder's f048-31-red.log records 503 with the historical rewrite.

## Commands from worktree root

- git diff --check ef0b726a HEAD
- cd projects/yaarian/services/backend and run ../../node_modules/.bin/tsc --noEmit -p ../../../../data/t052-s3-a/tsconfig.json and ../../node_modules/.bin/eslint src --ignore-pattern 'src/zz-s4b-head-privacy.test.ts'
- In that backend directory run flock -w 1500 /tmp/yaarian-tests-a.lock env DATABASE_URL=postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian YAARIAN_TEST_DATABASE=yaarian_t052s3a_test ../../node_modules/.bin/vitest run --no-fsModuleCache --maxWorkers 2 --exclude 'data/**' src/friend src/safety/ src/auth/ src/staff/ src/discovery src/lock-sites src/t1- src/pair-lock.test.ts src/pair-lock-orderings.test.ts src/shown.test.ts src/voice-question-off.test.ts src/call-refs-reports.test.ts src/bio-opener-missing.test.ts src/backend.test.ts src/calls-closing.test.ts src/talk/block-closing.test.ts src/line-block.test.ts src/account-created-at-migration.test.ts
- projects/yaarian/node_modules/.bin/tsx data/t052-s3-a/scan.mts
- flock -w 1500 /tmp/yaarian-tests-a.lock bash data/t052-s3-a/probes.sh
- bash data/t052-s3-a/faults.sh

Use fresh log names for a rerun. checks.log and scan.log are sandbox failures. Use scope.log and scan2.log instead.

## Results and corrections

The first probe incorrectly expected an expiry 49 hours ago to be before a line 50 hours ago. Discard probe.log and use probe2.log. The corrected fixture sets the line to 48 hours after checking equality and adds a real profile read. Run from the worktree root with the database environment in probes.sh.

- flock -w 1500 /tmp/yaarian-tests-a.lock projects/yaarian/node_modules/.bin/tsx data/t052-s3-a/probe2.mts
- flock -w 1500 /tmp/yaarian-tests-a.lock projects/yaarian/node_modules/.bin/tsx data/t052-s3-a/guards.mts

Both passed. The action comparisons used a valid ID whose row was removed and compared all headers except Date. The suite also compares against freshly generated IDs. Equal cutoff was listed, one microsecond past was hidden. Four consecutive attempts with either the sender or the oldest request locked left both rows in place. Ten shared-recipient cases kept usage unchanged through two deletions. The final clock-only loss rolled the marks back. Profile visibility after a clock reversal is F-T-052-1460.

Scope passed 1,833 tests in 114 files. Typecheck, lint and diff check passed. The adapted builder order probe passed 13 schedules and emitted MaxListenersExceededWarning while reusing pools. The 100,000-row candidate changed from 5.318 ms to 0.034 ms. The sweep used friend_requests_expiry before and after, with a separate sequential scan on the update join. Every runtime fault printed LOADED and both migration variants printed APPLY. Of seven, swapped index columns and restricting mark updates to answered rows failed. See result.json for the surviving five variants.

I did not run the full suite, repo gate, mobile tests, worker kill or a live three-day shutdown. I read the builder's kill log. The tests use assigned databases via the supplied environment. The existing app-wiring test constructs a separate explicit config with the development default URL.
