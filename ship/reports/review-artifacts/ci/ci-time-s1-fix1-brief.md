# T-047 S1, fix pass 1 (after the fresh Opus review of 81af5c13)

You know this slice; no read-back is needed. Branch `agent/T-047-ci-workers`, start from `81af5c13`, new commits only.
Findings: `/home/fraz79/projects/paseo-trial-repo/data/reviews/t047-s1-opus-r1.json`; the reviewer's tests: `ship/reports/review-artifacts/ci/t047-s1-opus-r1/` in the main checkout.

1. **F-T-047-1 (MAJOR).** The poll you added waits for a ring push that the server may rightly never send (the accept commits first), or that came before the list was emptied. In `scripted()` of `accept-marker.test.ts`: move `voip.length = 0;` up, before `const scenario = await ringing();`, wait for the ring push of this call directly after `ringing()`, and take out the poll after the accept:
   ```ts
   voip.length = 0;
   const scenario = await ringing();
   await expect.poll(() => voip.some((push) => push.payload.callId === scenario.callId)).toBe(true);
   ```
   Keep the check that it is a `call.ringing` push. Show it with the reviewer's late and early cases (`repro-fixed-late`, `repro-fixed-early`: green with the fix; `repro-late-head`, `repro-early-head`: red before), and run the file 10 times on one core.
2. **F-T-047-4.** Put `vitest.config.ts` under the type check if that is one line and changes no build output; show that a misspelt option then fails `npm run typecheck`. If it is more than that, leave it and say why.
3. **F-T-047-3 and 2: the text** (`data/pr-ci-s1-body.md`): the push race was a test that relied on luck, now fixed by waiting before the accept; at least 42 `expect.poll` calls have no limit of their own and use Vitest's 1 s, which this change does not raise; `vitest list` reads files statically unless `--staticParse=false`; the one 503 was the 1 s limit for the lock on the pair key, and load as its cause is likely but not shown. Compare the lists of tests again with `--staticParse=false`.
4. F-T-047-5 is old and goes to the task that connects a push sender. Nothing to do.

Checks: `npm run typecheck`, `npm run lint`, `accept-marker.test.ts`, and the full backend suite ONCE with `CI=1 taskset -c 0,1` (**ask me before you start it**; other agents use the test database). `bash scripts/check.sh`.
Push once, when all is green; no pull request. Commands as in D-331: new scratch files with your write tool, full paths, short plain commands, no heredoc, no variable in a redirect. A blocked git command: report the code and WAIT. No `git fetch`, no install. Finish with a short message: head, results, open points.
