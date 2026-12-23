# T-039 S4.6 (a small program that slows down the USB connection for a measurement): second review at 45ba7e6d

**Read-back first (D-283).** Answer five short lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

- Head `45ba7e6d`, checked out; packages installed. **Your object is `93c1fc02..45ba7e6d`**, above all the new part `45de7c7c..45ba7e6d`: one program (261 lines) and its tests (331) in `projects/yaarian/scripts/`. 93c1fc02 is PR #204 (the phone-test runner; not merged, reviewed later). No pull request yet (GitHub checks are stopped for a billing reason; not a finding).
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`), folder `ship/reports/review-artifacts/T-039/`: the brief `s4-6-delay-brief.md`; the text `pr-s4-6-body.md`; `reachable-test-server.md` sections 5 and 6; `t039-s4-harness.md` sections 0, 1, 3. Also D-302, D-305, D-324 in `ship/decisions.md`; `docs/review-protocol.md`.
- Settled with the author after the brief: the numbers of D-324 (0, 100, 300, 1,000 ms) are ROUND TRIPS, so half in each direction; the first bytes from the phone on a new connection wait one round trip more, like a handshake, and this can be switched off. The size is accepted.
- First review (fresh Opus, PASS at 45de7c7c, 561 to 568 MINOR): `data/reviews/s4-6-opus-r1.json`, files `ship/reports/review-artifacts/T-039/s4-6-opus-r1/`; brief of the pass `s4-6-fix1-brief.md`. New since then: one instance for each phone with several ports that share the rate and the hold; a hold is a dead link (what had not arrived when it began, or is sent during it, sets out when it ends, and an unfinished handshake starts again). **Judge first:** are 561 to 568 closed, is this model of a hold right for the purpose, and is the plain delay still exact?

## Judge
1. **Would a measurement made with it be right?** The delay for each direction and for a whole exchange (a WebSocket opening, a request with an answer), many small pieces in a row (does the delay add up wrongly?), large bodies, both the delay and the rate limit together, a busy computer. If it is wrong, in which direction would the user's decision about the 30 seconds be misled?
2. **The bytes:** never changed, lost, doubled or out of order; half-closed connections, resets, a slow reader, a target that is not there, `close` during a transfer.
3. **Only this computer:** can it be made to listen or to connect beyond 127.0.0.1 (`localhost`, IPv6, names, port 0, odd values)?
4. **Nothing about the content** is written anywhere, also not in an error. The traffic holds sign-in keys and room tokens.
5. **Clean end:** no process, socket or timer left; memory for each connection limited.
6. Are the tests stable on a busy computer, and do they fail when their line is taken out (samples)? Is the text true, and are its limits complete? Note: CI does not run the tests in `scripts/`; that is known and goes to the backlog.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. At most 2 workers, about a minute per run. No phone, `adb`, Docker or listener beyond loopback.
- Commands as in D-331: new scratch files with your write tool, full paths, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier agents alone. No private data to any outside service.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings, what you ran, what you did not verify.
