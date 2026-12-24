# T-041 S7 P6: the runtime of the person who is asked, and where both sides meet (nothing is shown)

You wrote the machine (P5). This slice connects it with the server, the timers and the app's life, beside the asker's runtime (P4), which exists: `apps/mobile/src/practice/{PracticeRuntime,askJoiner,practiceScope}.ts` on `agent/T-041-s7-p4c-wiring` (84e4263d; its review runs at the moment). No screen; the switch `PRACTICE_SCREENS_ENABLED` stays off, and then nothing is created.

**Read:** the plan `t041-s7-screens-design.md`: sections 1.2, 1.3, 2.2, **3 whole (the table "Meeting": every row is yours now)**, 6.1 rows P6, **10 whole**; **your own list for P6 in the head of `answerMachine.ts`: every point has a test here**; the texts `pr-t041-s7-p4a-body.md` to `-p4c-body.md`, `pr-t041-s7-p2d-body.md`.

**Branch:** new `agent/T-041-s7-p6-answer-runtime` in your folder; first commit: the ordinary merge of `84e4263d` (P4c) and `9c24f7f6` (P5e).

1. The effects of the machine become requests, reads and timers, as in P4; what both runtimes need is taken from one place (move it, do not copy it), without changing what P4 does.
2. The accept gets a limit of 10 s by its signal (F-T-041-2112); `joinPractice` with the call from the accept; `connected`, `over` with `silent`; the take-back.
3. The own state (`GET /v1/me/practice`): read at start, at each socket open, and when a create or accept is refused with one of the two words; kept for P8. An unknown field `requestsOn` may come (a server slice adds it): it is kept if known, otherwise dropped.
4. The name of the asker: read once from the profile when the card comes, 1.5 s at most, else "Someone"; never at an end.
5. **One call slot, two machines:** what the asker's side and the asked side tell each other (a yes to B's card while B waits for C; two crossing requests: the 409 leads to the card; `callSlot` for both; a list result goes to both).
6. A block: `blocked` at the tap, `blockFailed` only if the person is not blocked after all.
7. The door for the card (P9): `yes(id)`, `notNow(id)`, `cancel()`, `close(id)`, one snapshot (card, how many more, text as a word, connecting).
8. Sign-out: declines nothing, ends what this session accepted and never joined, 5 s at most, then silence.

**Plan the cut before you write tests** (I expect P6a = 1, 2, 7, 8 and P6b = 3, 4, 5, 6; each under 400 lines) and tell me in one line. Tests: rows P6 in 6.1, every row of "Meeting", one deliberate fault for each promise.
Collect open cases while reading, then stop once with options and your recommendation. Checks, commands (short single steps; no heredoc, no `awk` or `sed`, no variable in a redirect, no load), texts and finish as before; the full app run once at the end.
