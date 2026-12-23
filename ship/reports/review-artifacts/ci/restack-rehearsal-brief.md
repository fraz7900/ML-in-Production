# Rehearsal: put all finished slices together on one local branch (nothing is pushed, nothing is merged for real)

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know) and your order of work in at most eight lines; then STOP until the orchestrator replies.

## What it is for
About thirty reviewed slices wait for the GitHub checks. When the checks run again they go onto `main` one after the other. **This rehearsal finds the conflicts and the contradictions between slices now,** while nobody is waiting, and writes down how each was solved, so that the real work is quick and safe. The result is a report and a throwaway branch, not code for `main`.

## The slices, in the order planned (all commits are in this repository; no fetch)
1. Checks: T-047 S1 `6923a63b`, S2 `097613cf`, S3 `3dd5dbea`.
2. Practice calls, first part: #197 `d5ca893a`, #205 `0e6d2018`, S3c `2dbed28d`, #206 `aa65f224`, S4a `6c88caa0`, S4b `b006ea5a`, S4b2 `b2f60d12`, S4e `5c6cf724`, S4c `ec2fb1fe`, S4d `19377682` then `caa0299e`.
3. Practice calls, S5: S5a `dfe0e94d` (with the comments `b04c2728`), S5b `c0be3fae`, S5c1 `c7c03b5d`, S5d `28ba52a5`.
4. Staying signed in: #200 `825d2610`, S3b `9ff34574`, S3c `0b0bbcef`, S3d `9449668d`, S3e `ef354c3e`, S3f `988083c7`.
5. Keeping one's account, T-048: S1+S2 `47455062`, S3a `4dbb3157`, S3b `fa1db22e`, S4 `bba7ef9c`, S4b `ad974aec`, S6 `d1b13879`, S7 `0ad6e3e7`.
6. Phone test: #201 `3e6ac79e`, #203 `15400159`, S4.3c `e334d459`, #204 `75fe23e8`, S4.4a `7c92fdad`, S4.6 `f49fdbd0`.
Many contain earlier ones; a merge that brings nothing new is noted and skipped. If another order gives clearly fewer conflicts, propose it with the reason.

## Do
1. A local branch `rehearsal/2026-12-23` from `origin/main` (`50b8f35e`) in the folder named in your prompt. **Never push it.** Ordinary merges, one for each slice, message "rehearsal: <slice>".
2. For each conflict: files, what each side wants, how you solved it and why, and how sure you are. Where two slices contradict each other in meaning (not only in lines), do not decide: take the more careful side, mark it, and go on.
3. **Look for silent contradictions**, where git reports nothing: two migrations with the same number or a wrong order; the lock scans; a word, event or status that one slice changed and another still expects; two hooks at the start or stop of the server (S4d and S5c1); the account status `closed` (T-048) in the loops, the token and the accept (S5a to S5c1); `app.ts`, `db.ts`, `lock-sites.ts`; tests that insert accounts without a sign-in (S6).
4. After each of the six groups: `npm run build:shared`, typecheck, lint, the tests of the touched files. At the end: the full backend suite, the mobile suite, the shared tests, `bash scripts/check.sh` and `npm run test:e2e`, **each after asking the orchestrator** (one heavy run at a time on this computer).
5. Known and expected: `scripts/e2e-consent-call.ts` line 225 belongs to S5a (`4ac1c91e`); small points that wait for this moment: F-T-048-241, 242, 244, 261, 322 to 324, 361, 363, 364; F-T-041-961, 962. **Do not repair them;** only say where each would go.

## The report: `data/restack-rehearsal.md`, at most 200 lines
A table (slice, merged as, conflicts, state of the checks); each conflict with its solution; the silent contradictions, ordered by how bad they are; the order you recommend and how to cut it into pull requests that are each green by themselves; what a real restack must repair in which slice; what you did not check. Write it as you go.

## Rules
- Change files only to solve a conflict or to make a merge compile, and list every such line. No new features, no repairs of findings, no test made weaker.
- Work only in your folder. No push, no fetch, no install except `npm ci --ignore-scripts --offline` when a lockfile changes. `package.json` or lockfile conflicts: tell the orchestrator.
- Commands (D-331): write and edit tools for files, full paths, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`; a blocked git command: report the code and WAIT; nobody uses `dcg allow-once`. At most 2 workers outside the agreed heavy runs. No `shipctl`, no memory files, no other agents. Nobody pushes to `main`, force-pushes or deletes a branch.
- The account is shared with the orchestrator: read narrowly, commit after each merge, and stop at a good point when the orchestrator asks.
