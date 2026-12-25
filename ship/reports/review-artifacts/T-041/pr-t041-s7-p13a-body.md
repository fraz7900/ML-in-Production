## T-041 S7 P13a: the last points of the asker's side

On `agent/T-041-practice-trunk-2` (91894509). First commit: the reviewers' probes as failing tests. Second: the fixes.

### What is fixed

- **2606:** the 10 s of a busy phone stop when `joinPractice` has taken the join.
- **2607:** a read that has been out for 3 s is no longer broken off; another goes beside it, and the first answer of any counts, until the 8 s are over. The network's return still breaks the old reads off and reads anew.
- **2608:** a request whose 10 s under a ring ended with "End" is written down as tried.
- **2609:** 20 s after the app begins to look in the list, with nothing known, it says "We couldn't send your request just now." "Try again" keeps the key while it is young, else reads the list first. Not after an unreadable success: that request exists. A list that hangs counts too.
- **2632:** the ended screen of a ring that was not taken counts as a ring, not as a call, so the ending shows afterwards. A ring taken on another phone of mine counts as taken.
- **2610, 2619:** one test for each of the six faults; the kept simulation runs a second time with a friend's ring, and goes red with the 2606 line taken out.

### Limits and timers of the joiner and the runtime

| What | Started by | Stopped by | What it does |
| --- | --- | --- | --- |
| Read limit, 8 s | the join | a read that counts; the word | "End", join over |
| Read beside, 3 s | each read sent | the next read or pause; a read that counts; the word | sends one more read |
| Read pause, 1/2/4 s | the last read out failed | the network's return; the word | reads again |
| Busy limit, 10 s | the first refusal of the join | **the join taken (new)**; the word | "End", join over |
| Busy pause, 1 s | each refusal | the word | hands the call over again |
| Net, 25 s | the controller holds the join | the next join; close | "End" if still joining |
| "End" limit, 10 s | each "End" | its answer | counts it as ended |
| Request limit, 10 s | each practice request | its answer | counts as no answer |
| `unsure`, 20 s (new) | the phase turns `unsure` | the next such turn; close | "not sent", only if still `unsure` |
| `retry` | a failed create | the next one | posts again, only while sending |
| `keyOld`, 60 s | the first POST | the next one | marks the key old |
| `read`, 2 to 10 s | a request that waits | the next one | reads it, only while waiting |
| `list`, 2/4/8 s | a failed list | the next one | reads the list, only while `unsure` |
| `slot`, 10 s | accepted while the phone is not free | the next one | "End", only if not yet joined |
| `leave` | a request left behind | the next one | tries its cancel again |
| `over`, 10 s | a join that ended | the next one | ends the "just over" doubt |
| `quota`, 60 s | each POST | nothing but close | frees one create of the six a minute |

"The word" is the joiner's one answer, or the stop of the join.

### Two older tests changed, on purpose

- `askFix1` "a read that hangs": it expected the first read to be broken off at 3 s. Now it stays out, and is broken off when one answers (2607).
- `askJoiner` "an ended screen holds the phone": it expected no ending after a ring that I declined. Now the ending is there (2632).

### Worth knowing

- With slow answers up to three reads of one call are out at once.
- 2609 is about 22 s after the tap: two creates, then the 20 s.

### Extra commit: four points on P12 and P10c

- **2681:** the two-app run now uses `ScopeOwner`, `callRuntimeFor` and `practiceRuntimeFor`. The file's head names what is not the app's own (media and native side; the socket's wiring, which is an effect of a screen) and why. A planted throw in `createCallRuntime` turns it red.
- **2682:** the "requests off" case also checks that the ending comes no earlier than a request lives, and compares the "Not now" text. With a 5 s request life planted in the backend it is red.
- **2683:** the limit counters are cleared by the set-up script (`ioredis`, as the backend declares it), which the app side asks over loopback; the jest config takes `jest-expo`'s transform instead of naming `babel-preset-expo`. No dependency or lockfile change.
- **2691:** the space in `SignedInApp.tsx`.

### Checks

- App tests: 213/213 suites, 3120 passed, 10 todo. `typecheck` in the workspace, `lint`, `test:e2e`, `check.sh`: pass.
- Not run: a phone. No dependency added. `PRACTICE_SCREENS_ENABLED` stays off.
- Size: about 355 added lines.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
