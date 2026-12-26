# Joined mobile review at d39141f37b835e3ddd2fc26f28951e9687c4af68

The directory name for replay is data/last5-astra in the worktree. Use the existing dependencies, npm run build:shared from projects/yaarian, then from projects/yaarian/apps/mobile run

```sh
../../node_modules/.bin/jest --config ../../../../data/last5-astra/jest.config.js --runInBand --no-cache --forceExit --testTimeout=180000 'last5-astra/(extra|o/session|s/fallback).test'
```

The five red assertions are saved in own.log. The tests assert the intended behavior. No service is needed. The config resolves older reviewers' imports to this worktree. Leave FAULT and APPSIDE unset.

* 048-662 holds the old session's status across explicit sign-out and registration. The new session has a request before a connection proof and hears a refusal after it. Only the old session asks, even after its response. The server would say suspended on the second call.
* 048-700 takes an unanswered doubt to a scheduled five-second retry and signs out. The timer is still armed. This checks cancellation, not access after sign-out.
* 048-579 writes two chat drafts and a practice report to the same person. The same giveUpDraft that PracticeReport uses on Close loses both chat drafts.
* 054-73 is an AppRoot test. Back and reopen before the first send answers. The new screen allows another POST even after success.
* 052-518 is the older server path in AppRoot. A pending pre-accept read keeps loading true while the first read after acceptance fails. A later foreground read opens chat.

For the additional red cases run the same command with the pattern 'last5-astra/(o/queue|o/remount|s/history|bursts).test'. The 052-640 reconnect happens before Show more, then Browse returns first. The stale page must be dropped while still making up the queued one-page refresh. queue.log shows the failure. before.log loads only the base DiscoveryScreen, and passes. The 054-73 remount keeps the same session scope. The 052-456 overlap loses a definitive 404. bursts checks the retry bound and a second refusal during an unanswered check.

The full review scratch also has test.py, cases.json and an individual log per fault. Each fault changes one module in the Babel transform, never on disk. The first line of the fault log identifies the changed module. Run python3 test.py from the scratch folder for the touched tests, mobile typecheck and fault series. A green result applies only to the named selection. The original a14.test.ts has no friendship in the answer and requires two GETs. sizes.test.ts supplies it and expects one. For the original search enumeration use --testTimeout=600000. allOrders.log supersedes the earlier timeouts. replay.log supersedes the missing helpers in run.log. thanksAgain.log supersedes the early second Back in added.log.
