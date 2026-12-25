# T-041 S7 P13a: the last points of the asker's side

All fix passes passed round 2, but one older serious fault was found (F-T-041-2606), and some small points. Findings with corrections: `data/reviews/t041-s7-p4d-opus-r2.json`, `-p4e-opus-r2.json`, `-p7c-opus-r2.json` (2632); probes (`probes/`), `faults.cjs` with `fix-busy-limit` and `fix-slot-joined-once` in `ship/reports/review-artifacts/T-041/s7-r2-opus/`.

**Base: the last joined trunk `91894509`** (`agent/T-041-practice-trunk-2`). Branch `agent/T-041-s7-p13a-asker-last`, about 250 lines, past 350 tell me; count BEFORE you write the last tests. Another builder makes P13b on the same base (the card, `answerMachine.ts`, `PracticeCard.tsx`, `PracticeLayer.tsx`, Settings): keep out of these. **First commit: the reviewer's red probes as failing tests.** Then:

1. **2606 (MAJOR):** the 10 s of a busy phone end the moment `joinPractice` has taken the join; look once more at every limit and timer of the joiner and the runtime, and write a small table into the text: what starts it, what stops it, what it does.
2. **2607:** a slow read counts: the second read goes out beside the first, the first answer of any of them counts, until the 8 s are over.
3. **2608:** a request whose 10 s ended with "End" is never joined again.
4. **2609, decided:** when the list, too, cannot be read, "We couldn't send your request just now. Please try again." comes after 20 s; "Try again" uses the same key while it is young, otherwise it reads the list first.
5. **2632:** a request that was closed while a friend's ring was there shows its ending after the ring was declined, cancelled or ran out (plan, section 10, point 2 of the first list); silent only after a call that the person took.
6. Tests: 2610, 2619 (the kept simulation gets a friend's ring; it must notice 2606 with your repair taken out).

No existing test is weakened. Checks, commands (no heredoc, no `sed`, short single steps), text (`data/pr-t041-s7-p13a-body.md`) and finish as before; the full app run and `test:e2e` once. The repository is public.
