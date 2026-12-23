# T-041 S5d (the call screen keeps the name it has shown): second review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- The head `28ba52a5` is checked out in your folder (branch `agent/T-041-s5d-name`); packages installed, shared code built. **Your object is `5c6cf724..28ba52a5`**, above all the correction `9b207f7f..28ba52a5` (252 added lines, 250 of them one test file). App only, no critical path. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only), folder `ship/reports/review-artifacts/T-041/`: the design `t041-s5-design.md` (row 9 of section 3, "App" in section 4, tests 11 and 12), the briefs `s5d-brief.md` and `s5d-fix1-brief.md`, the text `pr-t041-s5d-body.md`; the first review `data/reviews/t041-s5d-opus-r1.json` with its test, jest configuration and breakages in `s5d-opus-r1/` (they contain full paths into a folder that is gone: make a scratch copy of the app in your `data/` and change `cacheDirectory` and `HERE`; the `react` mapping is needed). D-345, D-347, D-368, D-369 in `ship/decisions.md`; `docs/review-protocol.md`.

## Judge
1. **Are 1001 to 1003 closed?** Run the first reviewer's 12 tests with the real renderer against this head.
2. **The new key:** is the call layer now really kept through every change of view during a call (chat, tabs, profile setup, waiting screens, a renewed sign-in), and rightly thrown away at sign-out and for another account? Does keeping it do harm of its own (a failed-block notice, an effect that listens for the foreground, an old runtime)?
3. **The author's own test:** it copies React's rule for keeping or renewing a component by hand, because the real renderer is not a declared package. Is the copy right? One sign to look at: case B2 was green at `9b207f7f` in the first reviewer's run with the real renderer, and the author reports it red there. Is its B2 another case, or is the copied rule wrong?
4. **Test 12:** it now runs `SignedInApp`'s real `onEvent`. The breakage with a `useEffect` in `CallLayer` stays unseen, because the helper runs effects once; the author says so. Acceptable? Judge by the harm: a request for the friend list after a call does not by itself show anything any more, because the name is kept.
5. Is the text true? Did anything else change?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run; independent parts side by side.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier agents alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
