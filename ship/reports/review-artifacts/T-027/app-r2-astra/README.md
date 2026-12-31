# T-027 Astra delta

**#288 FAIL** on 368. **#289 FAIL** on 391 and 393. See result.json for all IDs, evidence, causes, proposed fixes and file locations at the respective heads. Original reviewer severities and tags retained. Test paths are relative to this folder. The two new standalone suites are extra.test.ts and session.test.ts. Copy them to the app's __tests__ for reuse.

## Reproduce

The scratch app already holds the second head plus the probes. From data/unfriend-app-review2/apps/mobile run

```
flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/extra.test.ts __tests__/session.test.ts
```

Six red cases for four findings. The other seven pass. On #288 run just the applicable cases with the following filter after preparing the first head.

```
flock -w 7000 /tmp/yaarian-tests-b.lock npm test -- --runInBand --runTestsByPath __tests__/extra.test.ts __tests__/session.test.ts -t '404|two concurrent|earlier late|remount in same'
```

Five green and 368 red on #288. The second history GET is a 404. A third GET on reopening fails, and the message and composer remain after DELETE 503. No new server delivery after removal is needed, only a delayed event.

From the worktree root, python3 data/unfriend-app-review2/prepare.py refreshes the copy. Argument first selects #288 app source and unfriend tests. Argument old selects 2bff42b22 app source and original reviewer probes. Without arguments it restores #289. The old comparison uses only extra and original probes. With old, 368 still fails, 391, 392 and both pending variants of 393 pass. For accepted 393 the old output was [offer false, warning false] and the new output [true, false]. Only the offer regression is new there. 391 loses both protections. Reconnect and the late reply are independent triggers.

## Other checks

- #288 selected original, unfriend and session-related tests passed 56/56 in four files before the extra cases.
- #289 selected 12 files passed 199 tests. The original 366 setup needed one q.online() after visiting, because the profile no longer initiates that extra read when listed. All assertions retained. The 365 probe now needs no extra read either. The dedicated 345 harness actually holds the unlisted read.
- Two additional unnumbered zzProbeO expectations failed independently on both 2bff42b22 and 53306a527 and were excluded from the 199. Direct rememberAsked after timeout is cleared by late 204, separately from 393's on-screen regression. A 409 neutral line survives an empty result as expressly required by f9ProfileLines 220 and 237. No new finding for either.
- Remount with and without simulated scope suspension, closing the scope, switching sign-in, 401, suspended and client_too_old responses, a refusal after 404, concurrent different removals, retry races, second removal for the same peer, older accepted plus pending and newer accepted after removal were exercised. A listed replacement wins independently of dates. Creation and acceptance use DB time under the pair lock. Pending is never filtered. No clock rollback or timestamp collision tested. No read loop observed.
- The three f5 files keep assertions. Only f5b changes vs 2bff42b22, keeping friends data consistent with its request fixtures. f9ProfileLines is unchanged. Ignoring knownFriend in the profile turned four f5b revisit cases red with the earlier profile and green with the new profile because actual listed friends suffice. They still check the visible warning, but no longer isolate the fallback. f9ProfileLines 200 catches loss of the fallback.
- To repeat mutations from the root on the default copy run flock -w 7000 /tmp/yaarian-tests-b.lock python3 data/unfriend-app-review2/mutate.py or the same with fallback.py. Each restores its changes. No reload and raw landing each killed by one test, raw call layer survived as waived. Pending-first bugs killed by 347 both ways and 345 incoming. Removing call guard, running guard, read threshold, Friends failure, event protection and date cutoff each turned one test red. The running guard was caught by double tap. The separate 361 test verifies the disabled link and allowed retry. Session tests use an in-memory scope and transport.
- No database, network service, devices, native accessibility or real calls. No full suite, lint, typecheck or CI. Only ignored scratch files changed.

