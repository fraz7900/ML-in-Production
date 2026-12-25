# T-041 S7 P8b and P11: the parts joined, then the time of a practice call (still behind the switch)

**P8b first, small:** branch `agent/T-041-s7-p8b-wired` from P7b's head `87280c21`; the ordinary merge of `afc2f279` (P8: asking from a profile, my own state); then the two lines that `pr-t041-s7-p8-body.md` names (the `practice` props for `ProfileScreen` and `SettingsHome`) in `SignedInApp.tsx`, with a test through the real wiring: from the tap on a profile to "Sending your request…", and nothing at all with the switch off. Push, send me the head in one line, go straight on.

**P11, the time of the call:** branch `agent/T-041-s7-p11-call-time` on top.
**Read:** the plan `t041-s7-screens-design.md` section 4 (rows "Call, beginning", "Two minutes before", "Ended at its time"), 6 row P11, 6.1 row P11, 9 (first point about `ended`), 10 ("Joining", points 3 and 6); `pr-t041-s7-p2c-body.md` (the two times in the snapshot); `practiceTexts.ts` (`lengthText`, `TWO_MINUTES_TEXT`, `TIME_OVER_TEXT`).

1. At the beginning of a practice call: "This call ends by itself after {n} minutes.", n from the server's two times, not a fixed 30.
2. "About two minutes left.", once, counted from what the app has seen (the length minus the time since it first saw the call), never by the phone's clock against the server's. A call that is joined late counts too long, which does no harm.
3. "The time for this call is over." only if the server's reason is `ended` and the length is nearly used up; else "The call ended.". Say what "nearly" is and why.
4. Each of them spoken once (`useSpoken`); the call's screen scrolls at the largest type, "End call" stays visible.
5. Friends' calls: nothing of it, and every test unchanged.

P11 about 260 lines, past 350 tell me; more than 400 stop with the cut BEFORE you write the last tests. Checks, commands (no heredoc, no `sed`, short single steps), texts (`data/pr-t041-s7-p8b-body.md`, `-p11-body.md`) and finish as before; the full app run once at P11's head. The repository is public: no personal or device details in commits and texts.
