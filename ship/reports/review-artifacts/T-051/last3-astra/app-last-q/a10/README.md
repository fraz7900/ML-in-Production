# Yaarian A10, 33f847da

The nine result files are in data/ within this folder. Copy the whole folder except cache/. Run from projects/yaarian/apps/mobile after npm run build:shared in projects/yaarian. No server or device. app.ts, world.ts and mount.ts come from T-048/a7g-opus-r1 and the Jest configuration from T-048/astra-a6d. All app behavior is tested at the joined revision. Classification at the earlier heads uses the individual diffs and earlier review artifacts.

    timeout 120 ../../node_modules/.bin/jest --config ../../../../data/astra-a10/jest.config.js --runInBand --testTimeout=25000 --noStackTrace --testPathPatterns='astra-a10/(access|practice|dead|peer|touch|requests|profile).test'

Nine expected red cases and three green controls in 8.1 seconds on the serial rerun. A previous peer run was affected by a timeout, including a standalone command timeout under host load. The failed-report case was repeated alone and then in the above run. Practice now uses an explicit timer for the one-second window after a slow mount in an exploratory run.

- dead.test.ts covers F-T-048-591 and 606 in one history. A controller 401 leaves the scope open, then a scoped 401 closes it but the socket reconnects even after that. All transport is simulated.
- requests.test.ts covers F-T-052-401. Reverse the order to see the control.
- peer.test.ts covers 403 (retry text) and 402 (history store behind Report). The latter observes the mounted store through a spy on configure. No disk or native memory inspection.
- touch.test.ts and practice.test.ts cover 406 and 421. Each sends just one grant, then leaves the measured rectangle and returns without releasing. The release is the only one. The card uses a fake door.
- access.test.ts covers 411. The press is cancelled, then a click without a gesture follows. One clock adjustment and a steady clock control.
- profile.test.ts covers 416 and 417. No pagination and no Show more.

    timeout 100 ../../node_modules/.bin/jest --config ../../../../data/astra-a10/jest.config.js --runInBand --noStackTrace astra-a10/clock --testTimeout=20000

Both timing observations passed. With the random source fixed at 0.5 a check came five seconds after the third refusal, the next at six minutes, and the next active answer on return reopened the app. A socket giving no callback after two failures did not start the watch in 15 simulated minutes. That is a boundary of the promise, not three reported failures. Native timeout behavior is unverified.

    timeout 120 ../../node_modules/.bin/jest --config ../../../../data/astra-a10/entry.config.js --runInBand --testTimeout=25000 --noStackTrace --reporters=default --testPathPatterns='(sessionRemount|walk|astra-a10/entry).test.ts$'

F-T-048-601 is an intentional fault in a test double. The two tracked suites pass 22 tests, the new real mount alone fails with the planted error. No tracked edits. This does not claim an actual startup crash at this revision.

    timeout 180 ../../node_modules/.bin/jest --maxWorkers=2 --cacheDirectory=../../../../data/astra-a10/cache/app --noStackTrace 'a7|walk.test|openChatGone|deleteAccount|deleteScreen|signOutQuestion|lateAnswers|registerAnswers|renewAfterRefusals|savedSignIn|suspended|clientSync.acceptance|cleanupRecord|reportWordsCall|sessionRenewOnline|signedInAppPractice|pr200-astra|h11bPoints|consentContract|s2AstraUi|surface.test|misc.test'

29 suites passed, 501 passed, 10 todo. Jest reported a worker teardown warning. The same selection with --runInBand --detectOpenHandles in place of --maxWorkers=2 passed again in 23.3 seconds with no open handles reported. No full app or repository run, live services, physical devices, native screen reader or switch. No changes to tracked files. No claim about subsequent repairs outside this batch.
