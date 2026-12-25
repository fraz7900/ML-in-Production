# T-041 S7 P13b: the last points of the asked person's side, the screens and the switch

Findings with probes: `data/reviews/t041-s7-p10d-opus-r1.json` (**FAIL: 2706**; `s7-p10d-opus-r1/`), `-p6d-opus-r1.json`, `-p7c-opus-r2.json`, `-p8c-opus-r1.json` (`s7-r2-opus/`, all under `ship/reports/review-artifacts/T-041/`).

**Base: the last joined trunk `91894509`** (`agent/T-041-practice-trunk-2`). Another builder makes P13a on the same base (`askMachine.ts`, `PracticeRuntime.ts`, `askJoiner.ts`): keep out of these. Two slices if it passes about 380 lines (P13b: 1 to 5; P13c: 6, 7), decided BEFORE you write the last tests. **First commit: the reviewers' red probes as failing tests.** Then:

1. **2706, decided (b):** the answers may move when the microphone sentence comes; "Report or block" is held for the same second as the two answers whenever something above it has moved; correct P10d's text.
2. **2707:** the sentence is scrolled into sight when it comes.
3. **2651, 2652, 2653:** a card that comes back by my own ask is announced; it does not carry the old "You can't accept while you are in another call."; a request that has just ended is not drawn again from an older list.
4. **2633:** closing the report panel does not announce the card a second time.
5. **2657 to 2659, the switch "practice requests":** after a 5xx the state is read before the switch goes back; the text about a failure goes when a later read shows that it was saved; my own state is read when the app comes to the front and when Settings is opened (one read at a time, the newest good answer counts).
6. Tests: 2654, 2660, 2631 (the covered waiting screen out of reach on both platforms first).
7. 2708 (the reviewer's probes can be taken over).

No existing test is weakened. Checks, commands (no heredoc, no `sed`, short single steps), texts (`data/pr-t041-s7-p13b-body.md`, `-p13c-body.md`, and P10d's corrected text) and finish as before; the full app run once. The repository is public.
