# T-053 S9d: fix pass 1 for S9c, and the last points of S9b

S9b PASS (round 2, all old points fixed); S9c FAIL because of F-T-053-96. Findings with corrections: `data/reviews/t053-s9b-opus-r2.json`, `-s9c-opus-r1.json`; reproductions and faults: `ship/reports/review-artifacts/T-053/s9-opus-r2/`.

Branch `agent/T-053-s9d-fixes` from `7f0efd17`, about 170 lines, past 240 tell me BEFORE the last tests. **First commit: the reproductions of 96 and 62 as failing tests.** Then:

1. **96 (MAJOR):** the keyboard closes whenever the call's screen comes, whatever was open before: chat, profile, the panel over the card, Settings, registration's fields. One place for all.
2. **61, decided:** "gone after the report was sent" means memory too: after a report was sent for certain, its words are nowhere any more. If the comparison of 43 needs something, keep a mark of the sending, never the words.
3. **62:** the same words are never stored twice by "Try again": after a late thanks, a failed second sending of the same report is dropped quietly, because it has arrived.
4. **97, decided, now:** when the call's screen or a new state of it appears, its buttons take no tap in the first half second, so that a finger that was typing or a double tap on "End call" hits nothing ("Accept", "Decline", "End call", "Close"). Not longer: a ring must be answerable at once. For a screen reader's activation the same rule must not make a button seem dead: if it cannot be told apart, half a second is acceptable; say so.
5. **63, 64:** the table and the two descriptions say the truth.
6. **65, 98:** a test for each fault that nobody noticed, first the two that bring 41 back, and the note line.

No existing test is weakened. Checks, commands (no heredoc, no `sed`, short single steps), text (`data/pr-t053-s9d-body.md`) and finish as before; the full app run once at the last head. The repository is public. Then a fresh reviewer looks at the fixes only (round 2 of S9c).
