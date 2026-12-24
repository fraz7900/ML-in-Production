# T-033 S3f: one report at a time (the user's decision D-466, question 11a)

If a person sends two or three reports one after the other before the first is answered, a report that FAILED can vanish without a word (F-T-033-841, 842; before them 642, 723, 783, 821: always the same root, several reports on their way at once). **The user decided: one report at a time. While a report is on its way, "Send report" is greyed out and says "Sending…", for at most 30 seconds.** Less code, not more.

Read (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): D-457, D-463, D-466 in `ship/decisions.md`; `data/reviews/t033-s3f-astra-r3.json`, `t033-s3f-opus-r4.json`; tests in `ship/reports/review-artifacts/T-033/s3f-astra-r3/` and `s3f-opus-r3/`; `pr-t033-s3f-body.md` there; `apps/mobile/docs/client-sync.md`.

Branch: `agent/T-033-s3f-two-lines`, new commits on top of `ea0f8c39`.

1. **One at a time, for the whole session,** not only for one panel: the session's `SafetyOutbox` knows whether a report is on its way (from the tap until its answer or the 30 s limit). While it is, every "Send report" (chat, profile, call) is disabled and reads "Sending…", and "Try again" for a report in the box is disabled too. Reading, chat, Block, Back and closing the form stay possible at every moment. A Block is never held up by a report, nor a report by a Block.
2. **Every failed report is told exactly until the person has dealt with it:** it is shown in the panel while that is in front, otherwise in the box; it goes away only when the same report has arrived, or the person closes it. Sending ANOTHER report does not make an older failed one vanish (821, 841). Two failed reports are two entries in the box, or one line with a count if the box can hold only one text: take what the box does today for two people, and tell me which.
3. **What falls away:** attempt numbers, the guard for overlapping answers (723, 783, 842) and every rule that only sorted reports on their way at the same time. What stays: a late success after the 30 s (`ApiClient.lateSuccess`) takes its own failure away and no other.
4. For a screen reader: the button says that it is busy (`accessibilityState` disabled and busy); when it is over, the result line speaks as today. Focus is not lost.
5. Only the word "Sending…" is new on the screen. Nothing in `packages/shared/**`.
6. Tests: the reviewers' cases for 723, 783, 821, 841, 842 that can still be made (a second tap while one is on its way now does nothing) say what holds now; new: chat and profile open one after the other while a report is on its way; the app in the background; the 30 s limit frees the button and a late success afterwards; a retry from the box beside an open form; sign-out during a report. Name in the text each older test that you changed and why.

About 180 changed lines, the app code should not get longer; past 260 tell me at that moment.

Checks: the touched test files while you build; at the end once the full mobile suite with 3 workers, typecheck, lint, `bash scripts/check.sh`. For a deliberate fault in Jest a cache folder of its own. Before the full suite: `pgrep -af "phone-call-test.ts"` (the user may be testing with two phones on this computer: then nothing heavy starts; never touch the folders `t-039-201-review-opus` and `t-039-s4-3-computer`).

Commands: files with your write or edit tool and full paths, no `sed`; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean`; the files of others in `data/` stay as they are. No fetch, no install, no pull request. Push once (ordinary push); nobody pushes to `main`, force-pushes or deletes a branch. Text `data/pr-t033-s3f-body.md` brought up to date (start from the one in the main checkout), without results of reviews.
Finish with: head, lines, each point with its test, results.
