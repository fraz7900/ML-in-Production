# T-041 S7 P7c: fix pass 1 for P7b, with the open points of P7a and P8

Review round 1: P7a PASS, P8 PASS, P7b FAIL (F-T-041-2534: on Android a screen reader hears nothing on the asked person's side). Findings: `data/reviews/t041-s7-p7a-opus-r1.json`, `-p7b-`, `-p8-` in the main checkout; probes and faults in `ship/reports/review-artifacts/T-041/s7-p7-opus-r1/`.

Branch `agent/T-041-s7-p7c-fixes` from `6edba0a5` (P10b), about 300 lines, past 380 tell me; count BEFORE you write the last tests. **First commit: the reproductions of 2534 (three cases), 2535, 2548 as failing tests.** Then:

1. **2534 (MAJOR):** on Android the card, "Connecting to {name}…" and every text of the asked side are spoken once, also a second request with the same words, and the texts of P10a and P10b on the card. Use one way for the whole app: a live region that already stands there when the text comes (a region drawn together with its text may stay silent), or `AccessibilityInfo.announceForAccessibility`, which exists on Android too: choose, give the reason, and use the same for the waiting screen (P7b's own doubt about TalkBack's first text). Never twice on either platform.
2. **2535:** under a friend's ring or call nothing of the practice side is spoken; it is said when it can be seen again.
3. **2548:** a tap on "Ask" that cannot be carried out says "Something went wrong. Please try again." on the profile.
4. **2550:** the two groups have names ("Language", "Sentence") for the screen reader; the second appears only when a language is chosen.
5. **2526:** the choices of the practice part are at least 48 high. The older chips, a friend's row and a found person's row stay as they are: name them in the text of P7a as not changed (its sentence "every button" is not true).
6. Tests: 2536, 2549, 2527 (first the four that the reviewer names, and the two of 2549).

No existing test is weakened. Another builder works on `askMachine.ts`, `PracticeRuntime.ts`, `askJoiner.ts` (P4d) and one on the Settings (P8c): keep out of these files. Checks, commands (no heredoc, no `sed`, short single steps), text (`data/pr-t041-s7-p7c-body.md`, and the corrected text of P7a) and finish as before; the full app run once. The repository is public. Then a fresh reviewer looks at the fixes only (round 2).
