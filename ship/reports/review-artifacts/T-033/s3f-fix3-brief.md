# T-033 S3f: take one addition out again (the user's decision D-457, question 8a)

S3f gives block and report a line each on chat, profile and call, and says those lines aloud. Its last pass (`33d37c8c`) added a special way of speaking for a failed block on a CALL (F-T-033-725). Both reviewers found serious faults, all from that one addition: a warning can stay unspoken (781), be repeated in another person's call (801 = 782), or be spoken with no screen in front (802). Calls are switched off in the app. **The user decided: take the addition out, keep the other repairs.**

Read (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): D-454, D-457 in `ship/decisions.md`; `data/reviews/t033-s3f-opus-r3.json`, `t033-s3f-astra-r2.json`; tests in `ship/reports/review-artifacts/T-033/s3f-opus-r3/` and `s3f-astra-r2/`; `s3f-fix2-brief.md`, `pr-t033-s3f-body.md` there.

Branch: `agent/T-033-s3f-two-lines`, new commits on top of `33d37c8c`.

1. **Out:** `shownOnCall` in `ReportPanel.tsx` and `CallLayer.tsx`, and the `live` exception that belongs to it. A failed block on a call speaks exactly as it did at `988083c7`: Android by its live region, iPhone by the ordinary rule (this screen still shows the person, and nothing lies over it).
2. **Stays:** only the place in front speaks (721), the warning is not cut off (722), a success does not take away the failure of a newer message (723).
3. **783:** the guard for 723 looks only at a failure of a LATER attempt. An older report that failed does not keep a newer one, which arrived, from being thanked; and the older failure is not lost without a word when the person goes on.
4. **784:** the sentence in `docs/client-sync.md` says truthfully what is hidden under a call and that the row of tabs is not. No change of the app for it.
5. The tests that demanded 725 go or say what holds now, each named in the text. The reviewers' cases for 781, 801 and 802 become tests: they must be green now and red at `33d37c8c`; those for 783 red first. 725 is named in the text as open until calls are switched on.

About 60 lines, more out than in; past 110 tell me. No look or words of a screen change. Nothing in `packages/shared/**`.

Checks: the touched test files while you build; at the end once the full mobile suite with 3 workers, typecheck, lint, `bash scripts/check.sh`. For a deliberate fault in Jest a cache folder of its own. (`phoneCallTest.test.ts` can fail under load by its 30 s limit, F-T-039-1786: run it alone then and say so.) Before the full suite: `pgrep -af "phone-call-test.ts"` (the user may be testing with two phones on this computer: then nothing heavy starts; never touch the folder `t-039-201-review-opus`).

Commands: files with your write tool and full paths; short plain commands, independent ones side by side; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch only in `data/<name>`, cleaned at the end with `agent-scratch-clean`; files of others in `data/` stay as they are. No fetch, no install, no pull request. Push once (ordinary push); nobody pushes to `main`, force-pushes or deletes a branch. Text `data/pr-t033-s3f-body.md` brought up to date (start from the one in the main checkout), without results of reviews.
Finish with: head, lines, each point with its test, results.
