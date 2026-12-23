# T-041 S5c3a (closing an account ends its call) and S5c3b (who has arrived): first review

Yaarian is a friends-first calling app. Practice calls are being built and are switched OFF. Your prompt says which of the two objects is yours; give one result.

- **A = S5c3a:** `e441e3cd..8c4819a1`, about 430 lines. When a person makes a new account on a phone, the old account is closed; a live call of the old account must then end like an ordinary hang-up for the other person. Also: a sign-in that ended while its token request waited gets no token (F-T-041-1201); a "missed call" push asks at send time whether the account is closed; and R1, the repair of a test helper from the join of all slices. Text: `pr-t041-s5c3-body.md`.
- **B = S5c3b:** `8c4819a1..5a9c83ef`, about 170 lines. The 30-second loop (`rooms/occupancy.ts`) ends a call in which one person stays alone. Who has ever arrived is now remembered for the CALL, the count of 30 seconds stays with the room (F-T-041-1081, 1301, 1321). The user made this a condition for switching that loop on (D-431). Text: `pr-t041-s5c3b-body.md`.
- `e441e3cd` joins all finished slices; it is not under review. GitHub checks are stopped for a billing reason; not a finding.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only; the texts are in `ship/reports/review-artifacts/T-041/`): `s5c3-brief.md` (what was asked), `t041-s5-design.md` sections 4 to 6, for A also `T-048/design.md` 3.4 and 3.5 (the closing and its order of locks), D-365, D-397, D-412, D-422, D-431, D-444 in `ship/decisions.md`, `docs/review-protocol.md`, `docs/threat-model.md`. For B: `data/reviews/s4d-astra-r3.json`, `s4d-opus-r4.json` and the reviewers' cases in `s4d-astra-r3/` and `s4d-opus-r4/`.

## Judge A
1. **One end, once, and the right one:** the closing beside hang-up, accept, decline, block, the loops, a repair that holds the row, a ring that runs out at that moment, a second registration. Force the orders with locks, not with sleeps. A closing that is rolled back leaves the call untouched and sends nothing.
2. **Does the other person notice anything** that an ordinary hang-up, cancel or decline would not show (events, order, pushes, `GET`, the four actions, token, report, times)? Settled: "End" of the other person answers 503 until the room is cleaned up; the app shows nothing of it.
3. **The closed account gets nothing more:** event, push (also from the ring sweep later), token. The new account on the same phone gets nothing of the old one.
4. **Locks and time:** no new order of locks, no wait longer than the closing's own limit, no deadlock; the database time read after the row lock.
5. 1201: is the sign-in read after the last wait, on every path that gives a token?
6. `sendPool`: the right pool from every caller, no connection held while waiting for another.

## Judge B
1. Is the rule true in all orders: two arrive, one leaves, the room is replaced, both rooms at once, an answer that was on its way, LiveKit errors, slow answers? Never end a call while two people are in it; end it about 30 s after one stays alone (what the design allows: about 36.5 s, longer only when the room is replaced).
2. The guard that stays per room ("an answer already on its way that cannot show somebody just let in starts no wait"): is it right there, and can it keep a wait from ever starting?
3. Memory: forgotten when the call ends, on every way it can end; nothing is kept without the loop; after a server restart as before.
4. The reviewers' model with random schedules, with and without the repair, and a model of your own if you see a gap.

## Both
Do the tests notice the faults (a few breakages of your own)? Are the texts and comments true? Were existing tests changed only as the text says?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed; "decision" stays null.
- Change no file in place; changed copies and your own tests only in `data/<name>` at the root of your folder, nothing in `/tmp`. Tests: single files, at most 2 workers, `--no-cache`, about a minute per run; no full suite, no load runs. Only the local test database with a schema of your own (`isolatedDatabase`), stand-ins for LiveKit; start, stop or change no container.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command ends that step and is reported with its code; nobody uses `dcg allow-once`.
- No commit, push, fetch, install, or write outside your folder. Leave the files of others in `data/` alone and unread, and your own scratch until the orchestrator has copied it. Nobody pushes to `main`, force-pushes or deletes a branch.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
