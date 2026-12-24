# T-033 S3f, one narrow pass after the Astra review (D-269)

`988083c7` (a line each for block and report on chat, profile and call): Opus PASS, Astra FAIL with one MAJOR (F-T-033-721) and four MINOR (722 to 725). `data/reviews/t033-s3f-astra-r1.json`, tests in `ship/reports/review-artifacts/T-033/s3f-astra-r1/` (main checkout, read only; `F-T-033-721.test.ts` is the reproduction, `jest.cjs` its configuration). Before: `s3f-brief.md`, `pr-t033-s3f-body.md`.

Branch `agent/T-033-s3f-two-lines`, new commits on top of `988083c7`.

1. **721:** only the place that the person really has in front of them speaks aloud. While a call (or any overlay) lies over a chat, the chat below is silent for the screen reader; its own line stays written there and is not announced later as if it were new. The reviewer's case red first, and the reverse one (the chat in front, a call that ends behind it).
2. **722:** if two lines change at the same moment, the warning is spoken first and is not cut off: one announcement with both texts, or queued if the installed React Native offers it safely.
3. **723:** a success for an older message does not take away the failure of a newer one.
4. **725:** the first failed block on a call is announced once, by the place that shows it; the retry is not announced twice.
5. **724** only if it costs a line or two; otherwise name it in the text as known.

Limits: about 130 lines with tests; past 180 tell me. No look or words of an existing screen change. Nothing in `packages/shared/**`. Checks: the touched test files while you build, the full mobile suite once at the end, typecheck, lint, `bash scripts/check.sh`. For a deliberate fault in Jest use a cache folder of its own. Look before the full suite: `pgrep -af "phone-call-test.ts"` (the user may be testing with two real phones on this computer: then nothing heavy starts; never touch the folder `t-039-201-review-opus`).
Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. Scratch only in `data/<name>`, cleaned at the end with `agent-scratch-clean`. No fetch, no install, no pull request. Push once (ordinary push); nobody pushes to `main`, force-pushes or deletes a branch. Text `data/pr-t033-s3f-body.md` brought up to date (copy the old one from the main checkout), without results of reviews.
Finish with: head, lines, each point and its test, results. Then a fresh Opus and a fresh Astra look at it once more.
