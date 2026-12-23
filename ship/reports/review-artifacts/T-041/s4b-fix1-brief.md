# T-041 S4b and S4b2, fix pass 1

You know this slice; no read-back. New commits only: S4b on `agent/T-041-s4b-room-rules` from `c3dec9ee`; S4b2 on `agent/T-041-s4b2-email-privacy`, which takes the new S4b in by a merge.
Both reviewers confirmed the core: nobody gets in with a wrong fact, and friend calls are the same (Opus compared 204 cases). Results in the main checkout: `data/reviews/s4b-opus-r1.json` (FAIL: 701 MAJOR, 702 to 705), `s4b2-opus-r1.json` (FAIL: 711), `s4b-astra-r1.json` (PASS: 721 to 723), `s4b2-astra-r1.json` (FAIL: 724). Tests and tried fixes: `ship/reports/review-artifacts/T-041/s4b-opus-r1/` (`fix-mint-precheck.ts`, `zz-refusal-path.test.ts`, `zz-practice-extra.test.ts`, `mutants.py`) and `s4b-astra-r1/`.
First commit the reviewers' reproductions as failing tests, then the fixes.

## S4b
1. **701 (MAJOR, with 702 and 721).** The time of a refusal must not tell a block from a hang-up. In `rooms/mint-precheck.ts`, after the line for `due`: an ended practice call is refused by the plain read, 403 `not_accepted`, with the fixed log code. Then every refusal of an ended practice call runs the same statements and waits for nothing, for the caller and for both sessions of the callee. The test compares the LIST OF STATEMENTS and the waiting (call row held by another transaction) for: hang-up, block, suspension, restriction, missing email, planned end passed and already ended; not milliseconds. Also check a RUNNING practice call: is the path the same for every reason about the other person?
   One more question for you to answer in your message: is there a like difference between a block and a hang-up for calls between friends, on `main`? Change nothing there; say what you see.
2. **703.** A refused practice join is logged once: fixed code `join_refused` with a second fixed field `reason` from the contract's list (`room_outdated` or `past_deadline` where the join is refused for those), after the commit, not again when a removal is tried again; through a function in `Services` beside `warnRoomCleanup`. No id, name or language. Friend calls log nothing new.
3. **704, 723.** Take over the five cases, and one join test with the person listed in the room that sees the removal of the right identity.
4. **705, 722.** The scan allows exactly the one combined expression, once.
5. The unnecessary cast in `lockCall`: take it out if it is only that.

## S4b2
6. **711 / 724 (MAJOR).** `expect(leaks(response.body)).toBe(false)` in the loop over the four profile and discovery replies; the reviewer's planted leak turns it red. Correct the sentence in the text of the pull request.

## Checks and finish
Typecheck, lint; `rooms-kind`, `rooms-s4*`, `join-*`, `webhook-*`, `admission*`, `account-created-at-privacy`, `email-confirmed-at`, `lock-sites*`, `accept-marker`, `calls-kind` in two commands side by side, at most 2 workers in total; the comparison of friend calls again; `bash scripts/check.sh`. The untracked copy `zz-s4b-head-privacy.test.ts` in your `src/` is still there: name your test files, so that it does not run with them.
Push each branch once, when green; no pull request. Bring both texts up to date. Commands as in D-331 (no heredoc, no variable in a redirect, no `rm` or `mv`). A blocked git command: report the code and wait. No `git fetch`, no install. Finish with a short message: both heads, results, open points.
