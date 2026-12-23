# T-039 S4.6 (a small program that slows down the USB connection for a measurement): last review at f855b866

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `f855b866`, checked out (branch `agent/T-039-s4-6-delay`); packages installed. The author used the same folder and is finished; leave the branch and other files in `data/` as they are. **Your object is `93c1fc02..f855b866`**, above all the last pass `45ba7e6d..f855b866`: one program (291 lines) and its tests (397) in `projects/yaarian/scripts/`. 93c1fc02 is PR #204 (the phone-test runner; not merged, reviewed later). No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-039/`: the briefs `s4-6-delay-brief.md` and `s4-6-fix2-brief.md` (the last pass); the text `pr-s4-6-body.md`; `reachable-test-server.md` sections 5 and 6; `t039-s4-harness.md` sections 0, 1, 3. The findings that led to the last pass: `data/reviews/s4-6-astra-r1.json` (581 MAJOR, 582, 583) with scripts in `s4-6-astra-r1/`. D-302, D-305, D-324, D-376 in `ship/decisions.md`; `docs/review-protocol.md`.
- Settled: the numbers of D-324 (0, 100, 300, 1,000 ms) are ROUND TRIPS; the first bytes of a new connection wait one round trip more, which can be switched off; one instance for each phone with several ports that share the rate and the hold; a hold is a dead link: what had not arrived when it began, or is sent during it, sets out when it ends. The size is accepted. CI does not run the tests in `scripts/` (backlog).

## Judge
1. **Is 581 closed in every order?** A hold that begins before, during and after a booked piece; shorter and longer than it; several connections in both directions that share the rate, also when one of them ends or is cut off during the hold; two holds one after the other; a rate that is changed in between; together with a delay. Is anything now counted twice, so that a hold costs too much?
2. **Would a measurement made with it be right?** Plain delay, delay and rate together, a five-second hold, a WebSocket opening, on a busy computer. In which direction would an error mislead the decision about the 30 seconds?
3. **The bytes** are never changed, lost, doubled or out of order, also around a hold with a rate limit.
4. **583**, and only this computer (127.0.0.1) in every case.
5. **582:** is the limit for large bodies said truly in the file and in the text?
6. Do the new tests fail when their line is taken out (samples), and do they stay green on a busy computer? The author says: margins of about 40 ms.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run; timing measurements by themselves, repeated once if they look wrong, with their scatter. No phone, `adb`, Docker or listener beyond loopback.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. If a plain command is blocked, that step ends and goes under "not verified"; report the code. Nobody uses `dcg allow-once`.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave your own scratch until the orchestrator has copied it. No private data to any outside service. No `.ai-handoff.md`, mem0 or memory files.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
