# T-039: the joined version for the measured call, and its dress rehearsal

Three repaired parts of the phone test live on three branches: the recorder with the table (`7fe603b4`), the command (`7849c020`), the phone screens (`1a3f275c`). The person needs ONE folder with all of them. Then the whole thing runs here once with everything real except the phones. No repair is made here: open points of the reviews stay as they are (the user is being asked, D-462).

## Part 1: join
Branch `agent/T-039-measured-session` from `7fe603b4`: merge `7849c020`, then `1a3f275c` (ordinary merges). Conflicts are expected in `phone-call-test-deps.ts`, `phone-call-test.ts`, `phone-test-gate.test.ts` and `phone-test-servers.ts`. Both sides' behaviour stays: the command's newer rules (planned / made / removing, SIGHUP and SIGTERM, the 10 s limit, "Left: …") AND step 7 with the recorder, its note `recording`, the live lines, the last look at the clocks. List every place where you had to choose, with both sides and what you took.
Checks: all phone script tests, the scripts' type check, typecheck, lint, the jest phone files and the `t039-*` suites, `bash scripts/check.sh`. Then the full mobile suite once (3 workers). Push the branch (ordinary push).

## Part 2: rehearsal
As in `s4-rehearsal-brief.md` (same folder here; its rules and its "First, without starting anything" hold; the older report is `rehearsal/report.md`, the stand-in `rehearsal/bin/adb` may be copied and extended), in your own folder. The app file: `data/yaarian-debug.apk` lies in `t-039-201-review-opus/projects/yaarian/data/`; do not touch that folder; the stand-in needs no real file, so make a small placeholder file of your own.
**After your list of the state now, tell me and wait for my word before the first real start** (the user may be testing with two phones, and other test runs may be going on).

Besides the six runs of that brief:
7. `--proof b` with a stand-in that also answers what step 7 asks: `logcat` with the app's lines for a long call and a call with Block (make them from the program's own test world, in real time but shortened if the program allows it; otherwise about seven minutes once), `dumpsys audio` with recording on during the calls, `date`. Look at every line that the person sees; then Ctrl-C, the record file, `--show` of it.
8. The same start, and at "Ready" Ctrl-C five times in five starts while two processes keep the computer busy (F-T-039-1747): the last line must always come, nothing may be left. Count.
9. The terminal is closed (a real pseudo-terminal) while step 7 records: the clean-up runs to the end, the record is whole and says how it ended.
10. A second program (your own, a small stand-in container name is not needed) holds port 8081 before the start: the command refuses and touches nothing.
Report `data/measured-rehearsal/report.md`: the table of the runs, what a person sees in order with the times, every sentence that is wrong or missing, and what the guide must say. Then the sentences for the guide of the measured call, ready to copy, in simple words for a person who knows nothing about code (start from `phone-session-guide.md`; new: two calls exactly, End on one phone only, "I hear the other side" once in the first minute and once from 4:30 on, End between 5:10 and 5:25, then the call with Block, wait for "The recording is complete", Ctrl-C).

## Rules
Files with the write or edit tool, no `sed`, no heredoc, no variable in a redirect, no `rm` or `mv`; short plain commands, about a minute each where possible, independent ones side by side. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch in `data/<name>` at the ROOT of your folder; files of others in `data/` stay unread. Containers: only the project `yaarian-phone-test` through the command and its script; no `docker rm`, no pull. The folder `t-039-201-review-opus` is never touched. No fetch, no install, no pull request; nobody pushes to `main`, force-pushes or deletes a branch.
