# T-041 S4b and S4b2 (who gets into a call's room, by kind of call): second review

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

Two objects, one review, **two separate verdicts**:
- **S4b:** `72b3d240..b006ea5a`, above all the new part `c3dec9ee..b006ea5a`. CRITICAL area `rooms/**`.
- **S4b2:** `b006ea5a..b2f60d12` (tests only).
The folder stands at `b2f60d12` (contains both); packages installed, shared code built. No pull request yet (GitHub checks are stopped for a billing reason; not a finding). The size (about 250 lines without tests) is accepted.
- In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): first round `data/reviews/s4b-opus-r1.json` (FAIL: 701 MAJOR, 702 to 705), `s4b2-opus-r1.json` (FAIL: 711 MAJOR), `s4b-astra-r1.json` (PASS: 721 to 723), `s4b2-astra-r1.json` (FAIL: 724 MAJOR); in `ship/reports/review-artifacts/T-041/`: the briefs `s4b-brief.md`, `s4b-fix1-brief.md`; the design `t041-s4-rooms.md` sections 2, 5, 8; the texts `pr-s4b-body.md`, `pr-s4b2-body.md`; the tests of the first round `s4b-opus-r1/`, `s4b-astra-r1/`; the recording of friend calls `s4b-friend-compare/`. D-292, D-302, D-340, D-345, D-347 in `ship/decisions.md`; `docs/review-protocol.md`.

## Judge
1. **701 (with 702, 721):** can anybody still tell from the reply, the list of statements or the waiting for locks why an ENDED practice call lets nobody in, or whether the other person hung up or blocked? For the caller and both sessions of the callee, for every way of ending. And the same question for a RUNNING practice call: the author says that all reasons about the other person take one path.
2. **Did the early refusal open anything?** A call that is ended for the plain read but not in truth, or the other way round, at the moment of accept, end, or a new call of the same people.
3. **703:** `join_refused` with a reason, once, after the commit, for practice calls only, from a fixed list, without id, name or language. Also when the event is handled twice, the removal fails, or the sweep comes later.
4. **Friend calls:** still the same as on the base (`aa65f224`) in reply, statements and locks.
5. **704, 705, 722, 723, 711, 724:** closed; the scan for the email column allows exactly the one expression, once; a planted leak in each of the four profile and discovery replies is found.
6. Do the new tests fail when their line is taken out (samples)? Was an existing test weakened? Are both texts true?

Known, not to be repeated: for calls between friends `main` tells a block from a hang-up (another code and another path); that is old and belongs to S5 (D-345). Attendance (S4c), the 30 seconds (S4d), ending a running practice call after a block (S5) are other slices. Nothing writes `email_confirmed_at` yet, so every practice token is refused today, on purpose.

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt.
- Change no file in place; changed copies only in this folder's git-ignored `data/`. Single test files, at most 2 workers, about a minute per run, your own schema on the local compose Postgres. Repeat a time-out by itself.
- Commands as in D-331: new scratch files with your write tool, full paths written out, short plain commands; no heredoc, no variable in a redirect, no `rm`. If a plain command is blocked, that step ends and goes under "not verified"; report the code.
- No commit, push, fetch, install, `sudo`, or write outside this folder. Leave the data of earlier reviewers alone; do not look at the other reviewer's results of this round. No private data to any outside service.
- Results as two JSON files, each `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: both verdicts, findings, what you ran, what you did not verify.
