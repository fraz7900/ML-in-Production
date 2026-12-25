# T-041 S7 P10d: the open points of P10a and P5a3

Both passed (`data/reviews/t041-s7-p10a-opus-r1.json`, `-p5a3-opus-r2.json`; probes and random driver in `ship/reports/review-artifacts/T-041/s7-p10a-opus-r1/`). Five MINOR points and one open question.

**Base: the joined trunk `05c11521`** (`agent/T-041-practice-trunk`). Branch `agent/T-041-s7-p10d-open-points`, about 180 lines, past 260 tell me. Another builder makes P10c on the same base (the panel over the card, `ui/PracticeLayer.tsx`, `ReportPanel`, the call's screen, and in `answerMachine.ts` the word "covered / uncovered"): keep your change in `answerMachine.ts` as small as you can. First commit: the red probes for 2561 and 2575. Then:

1. **2561:** a microphone question that never gets an answer does not hold up later ones: after its 60 s, or as soon as the app comes to the front again, the next tap looks at the permission anew.
2. **2575:** when a yes to A was taken by the server and no call follows, the other cards are read before one is drawn (the server closed them with the yes).
3. **The three unexplained seeds** 500214, 601231 and 700658 (`random2.test.ts`): each drew a card that the server had closed more than 12 s earlier. Run them against your head: is it 2575, a lost last event (then allowed: the read comes 2 s after the length), or something else? Say which, for each. If something else: repair it with a test, or stop and show me.
4. **2562:** the microphone sentence is inside the scrolling part of the card, so that at the largest type the title stays; the answers do not move (F-T-041-2479).
5. Tests: 2563 (five promises), 2576.

Checks, commands (no heredoc, no `sed`, no variable in a redirect, short single steps), text (`data/pr-t041-s7-p10d-body.md`) and finish as before; the full app run once. The repository is public.
