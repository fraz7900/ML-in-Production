# T-041 S6 design, revision 5: create a request without races

Yaarian is a friends-first calling app. Two people will be able to ask each other for a practice call (switched off until much later). The design, revision 4, was checked by a fresh Astra before anything is built: FAIL with 4 MAJOR (F-T-041-1281 to 1284) and 5 MINOR (1285 to 1289), `data/reviews/t041-s6-design-astra-r1.json`. You write revision 5.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-041/`: `t041-s6-design.md` (revision 4), `s6-design-brief.md`, `s6-design-trial/`, `t041-s5-design.md`, `t041-s3-calls.md`; D-407, D-409, D-430, D-444, D-447, D-449 in `ship/decisions.md` (settled); `PROJECT.md`, `docs/threat-model.md`, `docs/lessons.md`. The server code the design stands on: `f96cd1d4` (`git show f96cd1d4:<path>`; it holds everything of S5c, T-048 and the earlier slices).

## My rulings, attack them if they are wrong
1. **1281, 1282, 1283: one idea for all three.** A create first takes an exclusive lock for each of the two people (the asker's and the recipient's *line*, or account if you show that this is enough), in a fixed order, BEFORE it reads any fact and before it touches any request row. Then all facts are read (switch, sign-in, email, blocks, limits, open requests of both), the expired rows of these two are closed, the row is inserted, commit. Nothing that can wait comes after the facts. So: no circle among creates, the daily and the open counts are exact, and nothing is decided before the last wait. Find the right place of this lock in the server's one order of locks (pair key, account keys, call row, request row; accept, decline, cancel, block, closing, sweep, sign-out) and show with the real functions that no circle appears. If a simpler lock does the same, take it and say why.
2. The sweep of run-out requests never waits for a create and never makes one wait for long.
3. **1284:** the key of a create is promised only as long as the request is kept, and at least 24 hours; the contract's sentence says so. The app throws its key away when the 60 seconds are over. No table of old keys.
4. **1285:** the first read after sending comes early (about 5 s) and then every 10 s while A waits, besides the events; a token request that meets 503 is repeated as today. Check it against the per-minute limits.
5. **1286, 1287, 1288, 1289:** take them in. For 1289: one honest sentence for both cases, without a promise ("They may not see this right now."); give me two proposals for the words, the user decides.

## Do
- `data/s6-design-rev5/t041-s6-design.md`: the whole design with the changes marked `[R5]`; about as long as revision 4, shorter where you can.
- A trial with real SQL (`data/s6-design-rev5/trial/`): the three-way circle of 1281 on revision 4's order (it should deadlock) and on yours (it must not); the switch turned off and the sign-out during the wait (1282); 19 + 2 requests at once, and 29 shown plus two askers (1283); 300 mixed rounds of creates, accepts, cancels, blocks and the sweep. A schema of your own on the project's local Postgres (`isolatedDatabase` or by hand, dropped by its full name), at most 10 connections, each run about a minute.
- A list for me: what changes in the contract S6-0, word by word; what changes in the list of 21 points; which slices change.

## Rules
You change nothing outside your folder; no code of the server, no commit, push, fetch, install. Files with the write or edit tool; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`; a blocked command is reported with its code, nobody uses `dcg allow-once`. The user may be testing with two phones on this computer, and a rehearsal of the phone tools runs (folders `t-039-201-review-opus`, `t-039-s4-3-computer`): never touch them. Start no other agents.
Finish with: what you changed for each finding, what the trial showed, which of my rulings you would change, open questions.
