## T-041 S7 P6b3: the two sides meet

`agent/T-041-s7-p6b3-wiring` @ `e99b8268`

**For users:** nothing yet; `PRACTICE_SCREENS_ENABLED` stays off.

**Changes:** new `meeting.ts` and the wiring in `practiceScope.ts`: one object for the session, own state read at start and at each socket open, the asker's lists passed to the asked side, one call slot told to both sides.

**The slot:** while a yes is out, the asker's side hears "busy". While the asker's side connects and no yes is out, the asked side hears it. A yes that is out keeps the slot; otherwise both would wait for each other and both calls would fail. If the yes fails, an open request of mine goes on waiting, and one accepted meanwhile is joined.

**Fix in this branch:** the asker's name is read when the request arrives, so the end of a call sets off no profile read.

**Tests and faults:** `practiceMeeting.test.ts` (the table "Meeting" and the wiring), `practiceAnswerJoiner.test.ts`. 17 faults in the meeting and the wiring and 2 for the name read, all red. `signedInAppPractice.test.ts` changes a type only.

**Results at this head:** app 192 suites, 2756 passed, 10 todo; typecheck and lint pass; `scripts/check.sh` exit 0.

**Size:** 155 lines of code (`537d7f9e`), about 340 of tests and the fix after it. Over 400 together; it can be cut after `537d7f9e`.

**Limits:**
- A request that was hidden by a call comes back at once, without the fresh read the plan asks for. That read, and the card's own expiry reads, are P5a2's.
- What lies on top of what on the screen is P9's.
- Not tried on a phone or against a server.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
