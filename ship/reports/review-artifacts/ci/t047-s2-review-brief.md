# T-047 S2 (a server test that no longer depends on how busy the computer is): short review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- The head `097613cf` is checked out in your folder (branch `agent/T-047-s2-join-check-time`); packages installed, shared code built. The author used the same folder and is finished; leave the branch and other files in `data/` as they are. **Your object is `8b8ba26e..097613cf`**: test code only, two files, a few lines. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only), folder `ship/reports/review-artifacts/ci/`: the brief `t047-s2-brief.md`; the text `pr-t047-s2-body.md`. The old faults that these tests guard: `ship/reports/review-artifacts/T-029/F-T-029-1121.sh` and `F-T-029-1161.join-check-positive-control.patch`. `docs/review-protocol.md`; `docs/join-check.md` in the backend folder.

## Judge
1. **Does each changed test still prove what it proved before?** Put the old faults back in a copy and see each changed test turn red for the right reason: the clean-up after the commit holds up a stored denial; the late commit (a) and (b); the outdated probe.
2. The two budgets went from 800 to 5,000 ms, one from 300 to 1,500 ms with a new lower bound of 1.4 s: can a real fault now hide in the longer time? Can the new lower bound itself fail on a slow or a fast computer?
3. The fixed wait of 300 ms became a wait for the held `COMMIT`: does it wait for the right thing in every order, and does it end if that thing never comes?
4. Were the author's 20 loaded runs a fair proof? Repeat a few under your own load.
5. Is the text true, also the list of the tight places that stay?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run; the local test Postgres is shared, about 10 connections at most.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
