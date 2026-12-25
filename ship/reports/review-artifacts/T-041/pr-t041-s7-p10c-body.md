# T-041 S7 P10c: fix pass 1 for the card's panel and the call's time (still behind the switch)

Branch `agent/T-041-s7-p10c-fixes`, from the joined trunk `05c11521`, head `0cee0ccf`. The first commit holds the review's cases of 2598, 2599 and 2590 as failing tests.

## What this brings for users
- A card whose time ran out under the report and block panel is read before it is drawn, so no dead card stands there after "Close" (F-T-041-2598).
- "Block" in that panel does nothing in its first second, so a quick double tap on "Report or block" blocks nobody (2599). Panels on profile, chat and call are as before.
- A practice call whose time is nearly used up and whose room is lost says "The time for this call is over." (2590).
- "About two minutes left." is not said when the app comes back with 90 seconds or less left (2591).
- "End call" stays clear of the system's bar at the lower edge (2592).

## Changes
- The asked person's machine has `covered`: reads go on under the panel, and uncovering counts as coming into sight. `SignedInApp` tells it when the panel opens and closes.
- `ReportPanel` has an optional `blockReady`; only the card's panel gives it.
- `CallController`: the warning's timer looks at the time when it runs; a lost room at the end counts as the end by time.
- `CallOverlay`: a practice call's screen is a safe area at the bottom. The other practice screens had it already.
- One lost space in `SignedInApp`.
- Two P10b block tests now wait the panel's first second before they press "Block".

## Tests and faults
- New `t041-s7-p10c.test.ts`: the findings; one table over everything that covers a card today (a friend's ring, a call, "Connecting", a text, the panel, the app in the back); the six promises of 2600.
- 18 deliberate faults, one at a time, each turns a test red.

## Results
- App: 211 suites, 3078 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- Size: 330 changed lines.
- A real loss of the connection in the last minute of a call now also reads "The time for this call is over.".
- "About two minutes left." that was shown before the app went into the back stays until the end.
- Nothing was tried on a phone: the lower bar, timers in the back, a real room at the end of the time.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
