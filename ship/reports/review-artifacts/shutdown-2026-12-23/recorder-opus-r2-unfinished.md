# T-039 S4.4d2, second Opus review of 58ab1a6b..5e2336da: UNFINISHED, NOT RUN

Stopped on 2026-12-23 at the orchestrator's request, because the computer is being shut down. No verdict, no result
file, no finding IDs given out. Everything below marked "by reading" has no reproduction yet.

## Done
- HEAD was 5e2336da, tree clean.
- Read in full: phone-record-time.ts, phone-record.ts, phone-recorder.ts, phone-record-io.ts, their diffs in the command,
  phone-recorder.test.ts, phone-record.test.ts, the round 1 findings, the fix brief, the PR text, D-450.
- Ran once: phone-record, phone-recorder, phone-record-io, phone-test-recovery and phone-call-test tests: 56 of 56 pass.
- Wrote no probe. No process of mine is left; every command ran in the foreground and came back.

## Suspected, by reading only
1. **1581, a narrow and wrong time still seems possible, in a wider case than the comment and the PR text name.**
   A span holds the truth only if the offset of the chosen pair of answers lies between the lowest and the highest
   offset at which a line of the same app start was written. It fails if the clock was set BACK and every line of that
   app start was written after it: `slowest - behind` is then 0, so nothing widens the late end.
   Example to try: answers every 10 s, clock set back 3 s at 11 s, first line of the app start at 12 s. Its stamp is 9 s,
   it falls between the answers of 0 s and 10 s, which fit, so `at` should come out near 9 s; the truth is 12 s.
   Two ways there: the app is started anew just after the set-back, or the first line of the run comes only then.
   Only lines before the next answer are hit, and only while their stamp is below the last answer before the set-back.
   `jumped` is true, but `untrustedFrom` (10 s) lies after the wrong time, so the line looks trustworthy.
   `arrived` (about 12 s) gives it away to a careful reader.
   The named rest ("while EVERY line of an app start lies in between") does not cover this: the start may go on for the
   whole run. Same kind: set forward and back, with no line written while the clock stood higher.
   Idea, not tried: give null to a stamp that could also belong to the stretch around a set-back.
   Severity not decided.
2. A single jump with lines of the same start on both sides looks right by reading: null between the two answers, wide
   elsewhere, never past the arrival. After one real jump, lines minutes away still become as wide as the jump
   (rest of 1585; honest, but the record does not say why).
3. `reverse --list` now has the 5 s limit everywhere, also in the preparation and in the clean-up, not only while
   recording. To check: does a slow phone now give a leftover in the clean-up?
4. If the user id or the clock of a phone cannot be read, no reader is ever started, and the only word on the screen is
   "Tap Start on it" after 20 s, which points at the wrong cause. The record itself says `notRead`.
5. The last clock answer after Ctrl-C: up to three tries of up to 5 s each, so up to about 15 s with a very slow phone.

## Not done
- Any own attempt at 1581 (fuzz over clock worlds, drift, sleeping computer), and whether "not known" swallows a healthy
  run, including how fast this computer's steady clock is slewed.
- 1582/1621 with real processes; Ctrl-C at every moment; processes left behind.
- The cut of a silent database connection (idea: a small stand-in server that goes silent; no Postgres needed).
- What the note says if step 7 throws, and the order of clean-up and an open `reverse --list`.
- Status of 1581 to 1588 and 1621 to 1626; the record of a made-up good and bad run; type check and lint.
