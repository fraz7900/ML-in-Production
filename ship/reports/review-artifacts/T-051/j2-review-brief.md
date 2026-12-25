# Review: T-051 J2a (friend calls off at the server, CRITICAL `calls/**`, `rooms/**`) and J2b (ready to ship), fresh Opus, round 1

Yaarian is a friends-first calling app. The first outside test has friends and chat, no calls. Until now calls were off only because no screen leads there; now the server has a switch. J2b makes the image name its commit and puts all settings into one list. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; D-516 in `ship/decisions.md`; `ship/reports/review-artifacts/T-051/j2-brief.md`; `data/reviews/t051-j1-opus-r1.json`, `t051-j1points-opus-r1.json`, `t051-j1b-opus-r1.json` (181 to 183, 196, 211); scripts of that review in `ship/reports/review-artifacts/T-051/j1-opus-r1/` (`staging.mjs`, `order.mjs`, `stops.mjs`: use them again); the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra/data/pr-t051-j2a-body.md` and `pr-t051-j2b-body.md` (claims to be checked).
**Your folder** is in my message: `git switch --detach 819bb174`, `npm run build:shared` in `projects/yaarian`. Own test database: `YAARIAN_TEST_DATABASE=yaarian_j2opus_test` (you drop it by its full name).

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| J2a | f6128ce2..f06bb521 | F-T-051-266 to 280 | `data/t051-j2a-opus-r1.json` |
| J2b | f06bb521..819bb174 | F-T-051-281 to 295 | `data/t051-j2b-opus-r1.json` |

**Look hardest at**
1. **Off is off:** with friend calls and practice off, any request of an ordinary, an old or a changed app, any body, any order, any state left from before (a ringing or accepted call in the database, a room that exists, a token issued before, a webhook that comes late, a consent, a push that waits): does anything ring, make a room, give a token, send a push or reach another person?
2. **What the refusal gives away:** the same answer and time for every id, friend, stranger, blocked, suspended, not existing; what does the app show?
3. **What protects goes on** with calls off: end, decline, cancel, block during a call, deletion, suspension, sweeps, the must-end loop; practice alone on, friend calls alone on.
4. **On is as before:** with the switch on nothing changed (old against new for the call's whole life).
5. **The start:** every setting in the README's list against `config.ts`, defaults, error words; the block for the first test: is it whole, is anything in it dangerous if copied as it stands? The two warnings: seen by an operator? Does a failed start still print one word only?
6. **The image** `yaarian-backend:first-test-2` (look and run only; `--rm`, names `yaarian-j2r-...`, 127.0.0.1; no build, pull, prune, `rmi`, `exec` into containers that are not yours): its commit, `check:image`, a start with the README's block, a stop.
7. The test over all routes: does it really cover them, and does a new route fail it? Faults of your own, `--fsModuleCache=false`; prove that each has loaded.

**Checks:** `calls/**`, `rooms/**`, talk, staff, config, start and stop, the lock scans, typecheck, lint of the changed files. No full run (clean: 3000). One test run at a time, at most 3 workers; other agents run tests too.
**Commands and the way to finish** as in `j1-review-brief.md` beside this file: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool); a dcg block is reported and not walked around. Scratch only in `data/t051-j2-opus-r1/` at the ROOT of your folder, without links, tool output inside it; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if people used it tomorrow. Only findings of T-051 in the files; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. No read-back: start, and finish with a verdict for each, the status of the old points, new findings in one line each, your answers, what you did not verify.
