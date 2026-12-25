# T-041 S7 P10c: fix pass 1 for P10b, with the open points of P11

Review round 1: P8b PASS, P11 PASS, P10b FAIL (F-T-041-2598). Findings with repairs: `data/reviews/t041-s7-p10b-opus-r1.json`, `-p11-`; probes in `ship/reports/review-artifacts/T-041/s7-p10b-opus-r1/`.

**Base: the joined trunk `05c11521`** (`agent/T-041-practice-trunk`: every slice of the app and the whole server). Branch `agent/T-041-s7-p10c-fixes`, about 250 lines, past 350 tell me; count BEFORE you write the last tests. **First commit: the reproduction of 2598 (and those of 2590, 2599 that exist) as failing tests.** Then:

1. **2598 (MAJOR):** the machine of the asked person is told that its card is covered (panel open) and uncovered; uncovering is the same as "comes into sight" (P5a3): length over means that the card is read before it is drawn. Look for every other thing that covers a card today and hold them in one table test: a friend's ring, a call, "Connecting", a text, the panel, the app in the back.
2. **2599:** "Block" in the panel that was opened from the card does nothing in the panel's first second (as the card's buttons), so that a quick double tap never blocks anybody. The panels on profile and chat stay as they are.
3. **2592:** "End call" and every lowest button of the practice screens keep the safe area at the bottom.
4. **2591:** the app looks at the time again when it comes to the front: "About two minutes left." only while more than 90 seconds are left; otherwise nothing is said.
5. **2590:** the room closes before the event: for a practice call whose length is nearly used up the sentence is "The time for this call is over.", not "The call lost its connection."; for every other case as today.
6. Tests: 2600 (six promises). The lost space in `SignedInApp.tsx:199`.

No existing test is weakened; friends' calls and panels unchanged. Another builder makes P12 on the trunk (`scripts/`, README): keep out of there. Checks, commands (**no heredoc, not an empty one either; no `sed`**; short single steps), text (`data/pr-t041-s7-p10c-body.md`) and finish as before; the full app run once. The repository is public. Then a fresh reviewer looks at the fixes only (round 2).
