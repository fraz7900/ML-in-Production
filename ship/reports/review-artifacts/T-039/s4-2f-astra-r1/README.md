# Independent review 81efe59c..fc847300

FAIL for the measured run. The two new major issues are 1542 and 1545. The old IDs refer to their original reproductions. In particular the fixes to counting a live call once and keeping a single clock do not establish that samples still contain data. The fix to the premature good-end sentence does not establish that the new missed sentence is true.

## Reproduction

Use the supplied worktree. Run each line separately from /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile. A copy in another directory requires updating absolute paths in tests and commands. The two privacy checks are repeated for Jest discovery. No real hardware or servers. The scratch tests use real controller, session, report and screen code with a hook shim and fake audio, event transport, timers and API responses. The shim does not implement a renderer or Android dispatch. Retained callbacks are explicit simulations only.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-control t039-s4-2f-screen t039-s4-2b-report t039-s4-1-pairing
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-wiring t039-s4-2a-wiring t039-s4-2a-call t039-s4-2d-screens
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-prior --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/audio.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/earlier.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/sample.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/wrap.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/privacy.test.ts
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-own --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/review.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/privacy.test.ts
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-more --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/more.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/privacy.test.ts
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-guide --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/guide.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/privacy.test.ts
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-headpaired --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/both.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/privacy.test.ts
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-basepaired --moduleNameMapper='{"^(.*/)?HarnessCall$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/base/HarnessCall.tsx","^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/base/harnessReport.ts","^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/base/callPanel.ts"}' --roots /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1 --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/both.test.ts /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/privacy.test.ts
```

- 46 and 29 passed in the six checked-in suites. One negative timeout warning in the first group.
- Prior probes 32/38 passed. wrap changes one listener count to one because a lateSuccess set added after outbox creation is not observed. guide tests lateSuccess independently with the listener set available at construction. Three old automatic stop expectations and two old remote message expectations stayed red, as did the old expectation that a logging failure rejects Block. The latter now succeeds.
- review has 3 passing controls and 6 failing expectations. more has six failures. guide has six passing probes. both has five failures on head and four on base. 1549's stale Noted is new. On base both phones used the singleton report because it lacked injection, so compare attribution to the latest connected number, not its literal value. both supersedes compare and the preliminary comparison which relied on injection absent from the base. Base copies map the three previous dev modules with unchanged logic and corrected import paths. All reproductions retain their failing expectations. For 1542 the missing blocked line is asserted as an observation before the failed wording check.
- Probe lifetime is separate from capture lifetime. The parent test uses real pairing and harness probe creation over fake native dependencies. The controller test simulates replacing that probe during audio and keeping it for a second call. The same retained runtime owns the original room and capture factories. A new process starts with new memory and line numbering. A new session inside one process gets an independent runtime but shares the app writer. No computer command was started.
- The late Block phase and missing or delayed final lines can each spoil a measured attempt. Missing confirmation should leave the result unproven. Delayed reporting can make a stopped call look much longer. Early loss of the probe makes the design's 48 known readings out of 60 unattainable. The future computer verdict was not run or inferred. The reader file is absent on this head.

## Android and guide

ReactActivity.java 68–82 forwards pause, resume and destroy. ReactActivityDelegate.java 195–210 and ReactDelegate.kt 149–169,342 forward pause and unload on destruction. AppStateModule.kt 41–58 emits background on pause, no second change on destroy and a separate event on focus loss. JavaTimerManager.kt 72–84,291 suspends ordinary timers. Focus loss in the notification shade, permission prompts, configuration changes and a short app switch do not by themselves invoke the cleanup. The app specifies portrait. An actual removal while paused ends even if a rebuild follows immediately. Native callback delivery and physical microphone behavior remain unverified.

Guide changes for the operator, in addition to the existing silence and cable rules

1. At Block, first check that both phones have gone quiet. If one still has a clock or says Waiting, tap End call there immediately. On B, “This call can't continue.” is local. Tap Close where offered. Only then might B show “Blocking…”. Wait while it says that. The 30 seconds applies to the request in the foreground, not a guaranteed visible countdown. Do not wait to stop continuing sound.
2. If B says it does not know whether the block arrived, use Block on the ended call if available, or Try again in the box about the block. A setup Try again is different. If neither appears and the message stays, stop the command and restart it. If an otherwise good end still has a retry warning, record both messages and do not count it as proven.
3. Do not follow the proposed “Ready … The block did not arrive” row as written. The earlier request may still finish. Record it and restart this measured attempt. For a separately confirmed failure, first end any remaining call and close both screens. Wait until both show Ready. A taps Call again, B accepts, then B blocks when both clocks are running.
4. The supplied guide is for the by-ear attempt. For measurement, keep both screens awake and both cables in. Confirm speech in both directions in the first minute and again when prompted from 4:00 after an early tap. Allow at least five minutes before End. Check silence and the microphone indicators after End and Block. Watch for permission denial, slow audio setup, loss of a peer, proximity or lock interruption, and a reset to pairing. Record exact messages and which phone showed them. Do not treat a rebuilt screen as proof of a complete recording of measurements.

## Deliberate faults

Each f directory contains a single changed copy. Imports point to the original adjacent modules. A mapped unchanged control passed all 10 screen tests. Every fault below failed at least one named test, including the first eleven previously missed faults. One worker and a unique cache per change.

1. callMemory removed or replaced "memory.blocking -= 1;". F-T-039-1382: a Block that throws inside gives its count back, and the server is asked at once failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f1 --moduleNameMapper='{"^(.*/)?callMemory$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f1/callMemory.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

2. callPanel removed or replaced "    void refresh(true);\n    watch();\n  };". F-T-039-1382: a Block that throws inside gives its count back, and the server is asked at once failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f2 --moduleNameMapper='{"^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f2/callPanel.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

3. callPanel removed or replaced "again ||= newer;". F-T-039-1382: a Block that throws inside gives its count back, and the server is asked at once failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f3 --moduleNameMapper='{"^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f3/callPanel.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

4. HarnessCall removed or replaced "{view.askAgain ? <Text>{HEAR_AGAIN_TEXT}</Text> : null}". F-T-039-1141, 1241: a screen built anew during a call goes on where the old one was failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f4 --moduleNameMapper='{"^(.*/)?HarnessCall$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f4/HarnessCall.tsx"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

5. HarnessCall removed or replaced "view.heard && !view.askAgain". F-T-039-1141, 1241: a screen built anew during a call goes on where the old one was failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f5 --moduleNameMapper='{"^(.*/)?HarnessCall$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f5/HarnessCall.tsx"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

6. callPanel removed or replaced "if (controller.blockPeer === counted) controller.blockPeer = blockPeer;". F-T-039-1382: a Block that throws inside gives its count back, and the server is asked at once failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f6 --moduleNameMapper='{"^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f6/callPanel.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

7. harnessReport removed or replaced "Object.assign(controller, original);". F-T-039-1141, 1241: a screen built anew during a call goes on where the old one was failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f7 --moduleNameMapper='{"^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f7/harnessReport.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

8. harnessReport removed or replaced "if (runtime !== undefined && finish !== undefined) runtime.finish = finish;". F-T-039-1141, 1241: a screen built anew during a call goes on where the old one was failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f8 --moduleNameMapper='{"^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f8/harnessReport.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

9. harnessReport removed or replaced ".catch(() => UNREAD)". F-T-039-1365, 1388: every line of both phones over six calls and a Block (event first) failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f9 --moduleNameMapper='{"^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f9/harnessReport.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

10. harnessStats removed or replaced "throw new Error(\"unreadable\")". readings: all pairs summed,a smaller sum reported as read, and null for what cannot be read failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f10 --moduleNameMapper='{"^(.*/)?harnessStats$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f10/harnessStats.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2b-report.test.ts
```

11. pairing removed or replaced "        refusals = 0;". F-T-039-1263, 1365: an ordinary answer between two refusals starts the count anew failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f11 --moduleNameMapper='{"^(.*/)?pairing$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f11/pairing.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-1-pairing.test.ts
```

12. harnessReport removed or replaced "quietly(() => writeLine(fields))". F-T-039-1381: with a line writer that throws, Accept, End and Block still reach the controller failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f12 --moduleNameMapper='{"^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f12/harnessReport.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

13. HarnessCall removed or replaced "if (AppState.currentState === \"background\") return end();". F-T-039-1366: a screen taken away in the background ends the call at once; one that is back does not failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f13 --moduleNameMapper='{"^(.*/)?HarnessCall$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f13/HarnessCall.tsx"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

14. callPanel removed or replaced "cancel?.abort();". F-T-039-1141, 1241: a screen built anew during a call goes on where the old one was failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f14 --moduleNameMapper='{"^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f14/callPanel.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

15. harnessReport removed or replaced "states.get(controller) ??". F-T-039-1141, 1241: a screen built anew during a call goes on where the old one was failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f15 --moduleNameMapper='{"^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f15/harnessReport.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

16. callMemory removed or replaced "memory.block = \"confirmed\";\n      tell(memory);". F-T-039-1383, 1364: Blocking, then not known, then not arrived, and the good end only on the server's word failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f16 --moduleNameMapper='{"^(.*/)?callMemory$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f16/callMemory.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

17. callPanel removed or replaced "} while (again && !stopped);". F-T-039-1141, 1387: a Block on its way survives a new screen, and a screen that is gone starts no read failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f17 --moduleNameMapper='{"^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f17/callPanel.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

18. harnessReport removed or replaced "if (result === \"ok\") phase(\"blocked\");". F-T-039-1365, 1388: every line of both phones over six calls and a Block (event first) failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f18 --moduleNameMapper='{"^(.*/)?harnessReport$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f18/harnessReport.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

19. callPanel removed or replaced "blocking > 0 ? \"sending\"". F-T-039-1383, 1364: Blocking, then not known, then not arrived, and the good end only on the server's word failed.

```
/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules/.bin/jest --runInBand --silent --cacheDirectory=/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/cache-f19 --moduleNameMapper='{"^(.*/)?callPanel$":"/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/data/s4-2f-astra-r1/f19/callPanel.ts"}' --modulePaths /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/node_modules /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/node_modules --runTestsByPath /home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s3b-call-kind/projects/yaarian/apps/mobile/__tests__/t039-s4-2f-screen.test.ts
```

