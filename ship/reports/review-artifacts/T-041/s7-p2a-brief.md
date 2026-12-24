# T-041 S7 P2a: the app can read a practice call (nothing is shown, nothing is joined)

**Read:** `ship/reports/review-artifacts/T-041/t041-s7-screens-design.md`: section 0 point 2, 3 ("Changed"), 5, 6 row P2a, 6.1 row P2a; the server's accept at `01622cff` (`talk/accept.ts`, the view it answers with) as context; `TalkCallView` in the contract; D-260.

**Branch:** new `agent/T-041-s7-p2a-read-practice-call` from the final head of P1, same folder.

1. `calls/callApi.ts`: separate methods for practice calls with `TalkCallView`: the accept (`POST /v1/talk-requests/:id/actions`, header `Call-View: 2`), reading a call, whatever else the call's life needs. **No union schema** (it would not drop unknown keys, D-260): the kind is known before each read.
2. `calls/callTypes.ts`: in the slot `friendshipId` may be null; a practice call is compared by `requestId`. `calls/callReads.ts` with it.
3. A reply about another request or another call than the one asked for is refused, not taken.
4. Friend calls: every existing test unchanged and green.
5. Tests and one deliberate fault for each promise: a practice call with an unknown extra field is read and the field dropped; the header is sent; no union; another `requestId` is not this call; `acceptedByThisSession` missing or false is kept as such.

No joining, no change in `CallController` beyond what the types force (that is P2b). About 300 lines; past 350 tell me; more than 400: stop and show me the cut. Count before the last tests. The three switches of T-039 and `PRACTICE_SCREENS_ENABLED` are not touched. CRITICAL rules, checks, commands (no heredoc at all, also not for appending), text (`data/pr-t041-s7-p2a-body.md`) and finish as in `s7-p1-brief.md`. If plan and code contradict each other, stop and show me both.
