# T-041 S5d (the call screen keeps the name it has shown): first review

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- The head `9b207f7f` is checked out in your folder (branch `agent/T-041-s5d-name`); packages installed, shared code built. **Your object is `5c6cf724..9b207f7f`**: 3 files, 173 added lines, 142 of them one new test file. App only, no critical path. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only), folder `ship/reports/review-artifacts/T-041/`: the design `t041-s5-design.md` (row 9 of section 3, "App" in section 4, tests 11 and 12), the brief `s5d-brief.md`, the text `pr-t041-s5d-body.md`. D-345, D-347, D-368 in `ship/decisions.md`; `docs/review-protocol.md`.

## Judge
1. **Can the name still change in a way that tells somebody they were blocked?** Go through every state of the call screen in the real controller, incoming and outgoing: ringing, connecting, connected, reconnecting, ended, a failed block, a call restored after the app was in the background or started again. Is `peerId` ever missing, or `overlay` false for a moment, while a call is still shown? What if the friend list is empty at first, or fails to load, or the block arrives before the first drawing?
2. **Can a wrong name appear?** Two calls right after each other, another account on the same phone, the same person after a new handle.
3. The name is kept in a `useRef` that is written while drawing. Is that right with React 19 as this app uses it (repeated or abandoned drawing, Strict Mode), and does it fit how this file keeps other things? Judge the effect, not the taste.
4. Is anything else different from before (when the screen shows, its texts, the safety panel)?
5. Tests 11 and 12: do they use the real parts, and do they fail when their line is taken out (samples)? Is anything in the list of point 1 untested that matters? Is the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run; independent parts side by side.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier agents alone, and your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
