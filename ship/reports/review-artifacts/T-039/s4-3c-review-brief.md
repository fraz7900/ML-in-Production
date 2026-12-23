# T-039 S4.3c (five small points of the last reviews of #202): first review

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `be03811492c7c6ca988bd6c8f65649f08ce3e35e`, checked out in your folder (branch `agent/T-039-s4-3c-small-points`); packages installed, shared code built. The author used the same folder and is finished here; leave the branch and other files in `data/` as they are. **Your object is `50b8f35e..HEAD`** (248 added lines, 190 of them tests): `phone-test-livekit.sh`, `e2e-media.ts` and their tests. Development tools only. No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only), folder `ship/reports/review-artifacts/T-039/`: the brief `s4-3c-brief.md`; the text `pr-t039-s4-3c-body.md`; the findings it closes: F-T-039-261, 262, 263 in `data/reviews/pr202-opus-r4.json`, 228 (rest) and 281 in `data/reviews/pr202-astra-r2.json`. `docs/review-protocol.md`.

## What it is for
`phone-test-livekit.sh` starts and stops a LiveKit of its own for the test with two real phones, beside the servers of other agents. `e2e-media.ts` proves, from the statistics of two media clients, that sound really went over the forced TCP connection in both directions. **A proof that passes although there was no sound, or not over TCP, is the worst mistake; the second worst is a proof that fails for a good run.**

## Judge
1. **The five points:** closed? Repeat the way each finding shows its fault.
2. **Can a good run fail now?** The new errors: audio on a connection that is not checked (263, tolerated in the first look only), audio on a side without connections, a pair that lost its nomination while it is still listed (281). Think of what WebRTC statistics really look like: entries that appear late, connections that are replaced, statistics from Chrome-like and native clients, counters of the other direction.
3. **Can a bad run still pass?** Your own cases around the same lines.
4. **The script:** without `node`, `check` and `stop` say so and end with 1; nothing else changed; the lock (a killed start keeps it as long as its child lives) with the fake `docker` only.
5. Do the tests fail when their line is taken out (samples; the author lists 13)? No existing test weaker? Is the text true?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed.
- Change no file in place; changed copies only in `data/<name>` at the root of your folder. At most 2 workers, about a minute per run. **No real Docker, no LiveKit, no phone:** only the fakes that the tests bring.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
