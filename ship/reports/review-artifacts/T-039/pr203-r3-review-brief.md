# #203 (T-039 S4.3a, clean-up helpers and backend options for the phone test): last review at 15400159

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `15400159b5a829c2eae829e45526ebe4245641a6`, checked out in your folder (branch `agent/T-039-s4-3a-cleanup`); packages installed, shared code built. The author used the same folder and is finished; leave the branch and the files of others as they are. **Your object is `origin/main...HEAD`** (`50b8f35e`), above all the last narrow pass `be8a0e96..HEAD` (122 added lines, about 95 of them tests). Development tools only. The size of the whole (852 lines, more than half of them tests) is accepted. GitHub checks are stopped for a billing reason; not a finding.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only), folder `ship/reports/review-artifacts/T-039/`: the brief of the pass `pr203-fix2-brief.md`; the earlier briefs `pr203-review-brief.md` (what these helpers are for: leave nothing behind, touch nothing foreign) and `pr203-r2-review-brief.md`; the findings before the pass: `data/reviews/pr203-opus-r2.json` (801 MAJOR, 802, 803; 804 is for #204), scripts in `pr203-opus-r2/`; the text `data/pr203-body.md` in the main checkout. D-388, D-390, D-393 in `ship/decisions.md`; `docs/review-protocol.md`.
- Settled: 726 and 746 (what the text filter lets through) are closed before S4.4; 728 and 804 belong to #204.

## Judge
1. **801:** in every combination of run, stop and drop failing or not: what does the caller of `withBackend` get? Every leftover is named (the database by name), the run's error comes first, and with a good clean-up the very same error object as before. An outage of the database in the middle of a run.
2. **802:** no note is ever written that cannot be read again, and the old note stays when the new one is refused.
3. **803:** are the seven protections now held by tests?
4. **Today's users of `withBackend`** (`e2e-m1*`, `e2e-media*`, `e2e-smoke`): the same results, exit codes and output as on main when nothing goes wrong; do they print a combined error sensibly?
5. A sample of what the first two rounds settled: a hanging step, a step added late, a foreign database, two runs at the same moment.
6. Is the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed. An open MAJOR goes to the user as one question; judge neither harder nor softer because of it.
- Change no file in place; changed copies only in `data/<name>` at the root of your folder. At most 2 workers, about a minute per run. No phone, `adb`, Docker or LiveKit start. On the shared local Postgres create and drop only databases whose name you made yourself in this review (or that `e2e-smoke.ts` makes and removes in one run), and end no process that you did not start.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
