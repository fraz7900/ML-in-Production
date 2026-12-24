# T-039 S4.2f review of fc847300..1a3f275c

FAIL for measurement. Use the JSON beside this directory for dispositions. The numbers at the start of test names are probe labels. The incoming ring probe 1801 is the wider reproduction of 1542.

## Reproduce

Run each command separately in /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile. Paths are absolute for this checkout. Files delta and neighbors use the first Astra review's review.test.ts fixture. Parent uses more.test.ts. The app code comes from the requested head except in the two mapped runs. The fakes use Jest time, a hook shim, simulated rooms, controllers from the app and no live network. A held fetch models the client still waiting for a response. No server concurrency or device timing is inferred from the fixture.

### head

21 passed including both delivery orders.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/cache-head  --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

### wiring

5 passed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/cache-wiring  --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2a-wiring.test.ts
```

### delta

13 passed. Four red probes 1801, 1802, 1804, 1805. The plain nonwritable property test passed in this Jest runtime. See the throwing setter in parent.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/cache-delta --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/delta.test.ts
```

### parent

8 passed. Two red probes 1803 and the direct third-peer request in 1543. The first test expects successful probe retention despite the historical name. It also checks a third mount with no friendship available from the server.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/cache-parent --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/parent.test.ts
```

### neighbors

3 passed. Two red probes 1806 and the third-peer safety box retry. The timed 315 second run includes 63 periodic samples and one final sample per phone.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/cache-neighbors --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/neighbors.test.ts
```

### base

Head tests on copies of the five earlier dev files with import paths adjusted. Ten red including 1541, 1542, 1545. One passing success control.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/cache-base --moduleNameMapper='{"^(.*/)?callMemory$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/base/callMemory.ts","^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/base/callPanel.ts","^(.*/)?HarnessCall$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/base/HarnessCall.tsx","^(.*/)?CallHarness$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/base/CallHarness.tsx","^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/base/harnessReport.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules -t '1541|1542|1545|1546|1544|1521, 1522|1543|1548' --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

### refresh

Only removed the refresh in moved. 1382 still passes, 1383 catches it. An explicit assertion on the API spy would make 1382 test its title.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/cache-refresh --moduleNameMapper='{"^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r2/refresh/callPanel.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules -t '1382|1383' --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

## What the results mean

- On the real path the method on ApiClient is writable, the controller and reporter methods are async, and the request starts synchronously. Even a synchronous throw in sending became failed, the microphone stopped and the function was restored. Assigning it back leaves an own property when the original came from the prototype. A throwing setter and a nested API call are deliberate stress cases. No such setter or second sender was found in the ordinary two-phone flow. No actual device microphone was tested.
- The two phones can receive a second ring before the original request completes if the remote phone ends the old call and calls back early. The guide tells the person to wait for both Ready, so this needs a departure from that instruction. The code nevertheless promises to withhold Call throughout uncertainty. The prior test at screen lines 571–583 positively expects Call again after a network error and a new incoming call. Change its first failure to a definitive 429 for the old refusal case. A separate timeout test should keep the first request alive over a ring and a cancellation. Confirmations identified only by peer cannot reliably identify which of several attempts succeeded. Keep the originating request identity with the send, or withhold attribution while ambiguous.
- A lost reply plus a missed event is unlikely on an intact local USB connection, but a single disconnected cable or stopped command can take away both paths together. A fast network failure before Close is enough to have no retry box after Close. I simulated this, restored mutual polling and saw the restart sentence until an explicit event arrived. Frequency was not measured.
- Session closure stops the reporter and restores methods. Retirement guards suppress reads before React cleanup. The panel clock and poll are cleared on component cleanup, and foreground removal has a one-second grace listener. No timers remained after cleanup and the grace period in the tested cases. Past final samples can still finish after close. The normal slow reader has two sequential two-second limits. The call number and seconds on the late line were still the original ones.
- React Native AppStateModule emits background on pause and a separate focus change. ReactDelegate unloads on destroy. Permission, shade, rotation or a short switch alone do not invoke screen cleanup just because focus changed. A real unmount while backgrounded ends at once, as tested. No physical lifecycle was observed.
- Wiring retains controller and runtime identity and adds the outbox. 1382 correctly treats an internal rejection as unknown. 1383 distinguishes a refusal from a lost answer and checks the safety box. The 1141 and 1241 assertions move restoration to session close, preserve abort and require the call's original 15-second sample. 1366 now requires the end before remount. Git history shows tests and repairs together in 440211b2, so the separate failing-test commit required by review protocol section 4 is absent. The mapped run independently established the three original failures.

## Guide

1. Keep the silence check and immediate End, then Close where offered.
2. Keep Blocking at step 16 after Close. The 30 seconds is from the request in the foreground.
3. Say “If the red box about the block offers Try again, tap it once. If the warning stays or returns, stop the command and start it again. This attempt does not count.” A report can have its own Try again, and another failed retry can leave the same red box.
4. Keep the supplied 20-second restart fallback after checking both cables and the command.
5. End only if A still shows a call. Close where offered. When both say Ready, A taps Call again, B taps Accept, then B taps Block once both clocks run. “Here” in the proposal refers to B, which reverses the original roles.
6. Keep the supplied correction. Tap when heard in the first minute. The prompt appears at 4:00 after that tap. Wait until 4:30 to tap again on each phone and end between 5:10 and 5:25.

## Script wrapper

Source only. Each of four synchronous child invocations has its own 30 second limit. The thrown error omits res.error, status and signal. No failed output was provided. One concrete race is that the fake script writes child.pid by redirection. The file can exist before its digits have been written. The test also assumes the child has been reaped at the instant the parent and pipes close. A zombie still has field 22 in proc stat. Poll for a complete positive pid and then for that child to disappear with bounded waits. Other timing assumptions include phone-test-gaps.test.ts lines 72–76 and phone-test-more.test.ts lines 187–190. Preserve spawn errors first and repair the identified failing assertion. Raising all timeouts without a timeout diagnostic would be speculative.

No full suites, external services, native build, real renderer, phone, script runner, computer verdict or release bundle. No policy block. The Opus evidence directory had no README.md. I used its body files and JSON. No additional reviewer results were sought.
