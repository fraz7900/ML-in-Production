## T-041 S7 P9a: the card of the person who is asked

`agent/T-041-s7-p9a-card`, on P7t: the card and its view model, then its tests

**For users:** nothing yet; practice screens stay switched off, and nothing draws the card yet.

**Changes:** new `viewmodel/practiceCard.ts` and `ui/PracticeCard.tsx`, driven only by the snapshot and the door of the runtime: the card (at most 60 % of the height, from the safe area down, scrolls inside, the answers outside of the scrolling part, one below the other, at least 48 high), "1 more request", the in-a-call line, "Report or block" (a callback), the texts with "Close", and "Connecting to {name}…" with "Cancel" over the whole screen. Both answers do nothing in the first second of a card, also when it comes back; each tap names the card it was drawn for.

**For P9b:** give the component the session's key; connect the `useSpoken` prop to P7a's helper (it gets each new text once, else null); the panel for "Report or block" comes with P10.

**Tests:** `practiceCard.test.ts`; 15 deliberate faults, all red.

**Results:** app 195 suites, 2813 passed, 10 todo; typecheck and lint pass; `scripts/check.sh` exit 0.

**Size:** over 400 by a little; it can be reviewed as the two commits.

**Limits:** not seen on a phone: the 60 %, the safe area and the largest type are checked as style values only. The card has no live region of its own; speaking is all in `useSpoken`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
