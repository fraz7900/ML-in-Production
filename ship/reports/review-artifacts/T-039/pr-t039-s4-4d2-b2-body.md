## T-039 S4.4d2-b2: what the person sees during the recording, and the readers' sheet (D-450)

On b1 (`ae022e08`), branch `agent/T-039-s4-4d2-b2-v2`. `scripts/**`, one line of the jest list and `docs/phone-run-rules.md`; no package. 190 lines added, 2 removed. `…-b2-person` is the earlier version on the old b1 and is not to be reviewed.

**What the person sees** (`phone-record-live.ts`, it judges nothing)
- When both phones are ready.
- Every 30 s during a call, one line: for each phone how long it is connected, when the last sound and the last reading came.
- When a phone does not answer (cable out), and when it answers again.
- "The recording is complete. Press Ctrl-C." after the call with Block, 15 s after the last end.
- A missing line of the app and a log reader that ended are said by the recorder (fix1); they are not said a second time here. With the cable out the person sees two messages: the reader ended, and the phone does not answer.

**The sheet** (`docs/phone-run-rules.md`, about 700 words): the eight rules, what NOT KNOWN is, disagreement is "not passed", the two things the hint cannot see, and the limits of the record (why a log reader ended, a reader that goes deaf, a clock set back during a reader's break, "with local changes", a standing block for rule 6).

**Tests:** `phone-record-live.test.ts` (both message paths), and the cable case in `phone-recorder.test.ts`.

**Not tried:** the messages have not been seen with real phones.

Checks: 313 of 313 script tests, type check and lint clean, jest phone files 28 of 28, `bash scripts/check.sh` 83 passed and 1 skipped. (`5a2fca1d`, with the recorder's last pass merged in: 316 and 28.)

### Changed by fix pass 1 of part b (`agent/T-039-s4-4d2-b-fix1-v2`, second commit), after a reader review
- 1665: "complete" is said only when BOTH phones' second call has begun and ended and 15 s have passed. Otherwise, 15 s after Block, the person is told once whose second call is missing and not to press Ctrl-C.
- 1673: after an unknown energy the same value is not new sound; the 30 s line names a phone with no call seen.
- The page: says at the top that whatever is forbidden or unseen begins with "!!" and a good run should have none, then "looked until"; rule 1 to the End tap; the three missing limits (dump at most 5 s before the tap, no 4 s without a look after it, 15.5 s for the 15 s) and 48 readings also in a longer call (1670); what a missing line number means, and the words of the table (1671). About 800 words, was about 740.

Checks at the head of the fix: 338 of 338 script tests (the LiveKit process test F-T-039-886 failed once in an earlier full run under load; 5 of 5 alone), type check and lint clean, jest phone files 28 of 28, `bash scripts/check.sh` 83 passed and 1 skipped. Over the brief's 390 lines, told when it passed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
