## T-041 S7 P6c: the open points of P6

`agent/T-041-s7-p6c-open-points` @ `429e3a63`, from `e99b8268`: `c5ee18e6` (the four red cases), `35546935` (behaviour), `429e3a63` (tests)

**For users:** nothing yet; practice screens stay switched off. One change is in code that runs today: a listener of the call controller that throws no longer stops a Block or an End.

**Changes:**
- 2415: when my yes ends while my own accepted request waits for the phone, the asked side hears "busy": no next card.
- 2408: the newest good answer about my own state counts; a failed newer read takes nothing away.
- 2394: at sign-out, an End that got no answer or a 5xx goes out once more, inside the 5 s.
- 2403: new `events/notify.ts`: every listener is told, and one that throws stops nothing. Its error is dropped, because these paths log nothing.

**Tests:** 2381, 2386, 2395 (the reviewer's file, `practiceAnswerRuntimeHolds.test.ts`), 2409, 2421 (all eight). 27 deliberate faults, all red.

**Results:** app 193 suites, 2782 passed, 10 todo; typecheck and lint pass; `scripts/check.sh` exit 0.

**Size:** 339 added, 13 removed.

**Limits:**
- The random runs of both runtimes are not in the app's tests: the reviewers' two files are about 650 lines, not small.
- 2416 and 2417 are not here (the asker's machine).
- Not tried on a phone or against a server.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
