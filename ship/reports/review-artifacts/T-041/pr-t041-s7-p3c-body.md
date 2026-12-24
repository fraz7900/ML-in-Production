T-041 S7 P3c: the asker's machine, leaving and conflicts

## What this brings for users
Nothing yet. The machine is used by no screen or runtime, and `PRACTICE_SCREENS_ENABLED` is off.

## What changes
On top of P3b, rules 9 to 12 of the plan (2.1):
- new `practice/askLeaving.ts`, the request walked away from: "Cancel" closes at once; the cancel is repeated after 1, 2, 4, then every 10 s and at `online`; after a 409 the request is read; an accepted one that this run sent and never joined is ended once;
- without an id the list is read, with the same pauses, and given up after 120 s; an accepted or pending request is taken only if it is the single one that fits;
- a new tap waits until the old request is settled. So there is at most one request left behind, not a list;
- a request this run did not send is never joined, ended or cancelled by itself; "Cancel it" (`cancelOpen`) is A's own act, "Close" (`cancel`) sends nothing;
- a 409 `conflict` reads the list: their request to me, my own open one, or "This isn't possible right now";
- a block of the person asked ends the waiting and cancels.

## What P4 must keep
- `callSlot` describes the phone's **other** calls only.
- A yes that cannot be joined within 10 s because of a friend's call ends silently.
- "End" is sent once and needs no answer back. A failed read or list while a request is being left counts for that request.

## Limits
- Two phones of one person that ask the same person in the same language with the same sentence, where this phone's reply is lost, cannot be told apart: this phone may then join, cancel or end the other phone's request.
- If the list is read before a late stored POST appears, that request is not cancelled; it runs out by itself, or a yes to it ends in the 30-second loop.
- Nothing was tried against a real server or a phone.

## Tests
New `__tests__/askLeaving.test.ts`, written before the code (22 of 24 failed without it). Deliberate faults, each turned a test red: cancel sent once; other pauses; 409 taken as done; no "End"; "End" without settling; cancel before the POST's answer; no list after a lost POST; first of two cancelled; list read never given up; new tap does not wait; waiting tap never sent; another's request ended; "Close" cancels; own open request not shown; no list read at a conflict; their request not seen; accepted one joined at a conflict; leaving cancels at a conflict; block ignored; any block counts.

## Results
- All app tests: 167 of 168 suites, 2366 passed, 10 todo, 1 failed: `phoneCallTest.test.ts`, "kills child group of execLiveKitScript on abort" (T-039), a child process still present. It passed alone. It failed the same way once during P1.
- Typecheck, lint and `scripts/check.sh` pass. No backend suite was run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
