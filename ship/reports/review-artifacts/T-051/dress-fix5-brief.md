# Two timings in one test file (T-051, F-T-051-770, 771, 775, 776). VERY SMALL. Approved by the user: D-590

Branch `agent/T-051-dress-fixes2`, from `3087b4e93a3bc3dd8c1b4c24268e12b778279564`. Astra (T-051.83, evidence `dress-fix4-s/`). Opus passed the same head (T-051.84, evidence `dress-fix4-o/`) with 775 and 776. Only `src/upgrade.test.ts` and, for 776, one line of `src/talk/accept-beside.test.ts` in `projects/yaarian/services/backend/`. No product code. Same limits as before; scratch `data/dress-fix5/`, own database `yaarian_dressfix5_test`, dropped at the end by its full name.

The rule behind both: when a wait in a test changes, no fault that ANY earlier version of the test saw may be lost, and no stand-still that any earlier version survived may turn it red. So a new timing is added beside the old one, it does not replace it.

- **770, both cases that use a connection a second time** (line 244, the ordinary refused request; line 295, the WebSocket). Each runs twice: the second request goes out at once after the first answer, and 300 ms after it (`it.each([0, 300])`, or the same thing in another short form). All the waits after the second answer stay in both.
- **771, "no answer at all" and "a long answer that is never read"** (line 153). First wait, with a limit, until the server has accepted the connection (the way `within` does it already); then the one `pause(500)` and the one look at `held`.
- **775, the same case.** A stand-still late in that pause still makes the rest too short, because only the time after the pause is measured. Take the time at the acceptance, and compare the WHOLE time from there until the server let go: more than the limit less 500 ms (the same demand as before: 500 ms of pause and 2,000 ms after it). The upper limit of `letGo` stays.
- **776, `accept-beside.test.ts:284`, "three closings behind a yes":** the yes counts as parked at any wait. Use `"advisory", true` as in `behind`, if that is the place it stops at; else say what you measured.

Proof, each before and after, cache off, proven loaded:

| Fault or stand-still | must be |
|---|---|
| Astra `stale` (150 ms of cleaning after an answer) | red, in both cases, at 0 ms |
| Astra `cut` / `http500` (cut 500 ms after the first answer) | red, in both cases, at 300 ms |
| Opus `left_timer`, Astra `reuse` | red as before |
| Astra `first` and `preaccept` (600 ms before the acceptance) | green |
| Opus `stall`, 600 ms, starting 0, 200 and 450 ms into the pause | green |
| Astra `early` (let go after 2.2 s instead of 3 s) | red |
| no fault | the whole file green, three times, two of them on one shared core |

Then typecheck and lint. One commit with your trailer, push, no pull request. Before you commit, compare your own diff with the rule above, line by line: which earlier timing is still there, and which is new? Put that in the report, with the full head, the table and the counts. If one point needs more than a few lines, stop and tell the orchestrator. Leave the scratch until it is copied.
