# Review: T-053 K2c, K2d, K2e (nobody else can tell a suspension from a block; what the staff command needs), fresh Opus, round 1, CRITICAL (`consent/**`, `auth/**`)

Yaarian is a friends-first calling app. Staff will suspend or ban with a command (next slice). The review of K2 found that a friend could still tell (F-T-053-236, MAJOR in older code, D-504) and several small things; these slices close them. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; D-491, D-498, D-503, D-504, D-513 in `ship/decisions.md`; `ship/reports/review-artifacts/T-053/k2c-brief.md`; `data/reviews/t053-k2-opus-r1.json` (236 to 242), `t053-k2b-opus-r1.json` (256 to 259), `t053-k1-opus-r2.json` (226 to 229), and F-T-051-112 in `t051-h10-opus-r2.json`; probes in `ship/reports/review-artifacts/T-053/k2-opus-r1/` (`warm`, `calls`, `channel`, `commit`, `crash`, `looks`, `kit.ts`: use them again); the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/pr-t053-k2c-body.md` and `pr-t053-k2d-body.md` (claims to be checked).

**Your folder** is in my message: `git switch --detach e0d998a5`, `npm run build:shared` in `projects/yaarian`. All your server tests run in a database of your own: `YAARIAN_TEST_DATABASE=yaarian_k2c_opus` (you drop it by its full name at the end).

| Slice | Diff | New ids | Result file |
|---|---|---|---|
| K2c | 7c7fb6df..e4cf6298 | F-T-053-286 to 300 | `data/t053-k2c-opus-r1.json` |
| K2d | e4cf6298..4ed532f9 | F-T-053-301 to 315 | `data/t053-k2d-opus-r1.json` |
| K2e | 4ed532f9..e0d998a5 | F-T-053-316 to 320 | `data/t053-k2e-opus-r1.json` |

**Look hardest at**
1. **Can anybody else tell now?** Again and by the time: a friend at the end of the friendship's first day, before, during and after a suspension, a ban, a lift; the person in a ringing and a running call; the gap between the COMMIT and the pass that it starts (ring sweep, reconcile, occupancy), which the builder names; the list of clocks in the builder's text: is one missing (v3 consent, practice, notices, retention)?
2. **The warm-up pass for everybody else:** does a pair of two active people still get what it got, once and as early as before? A pair whose suspended half is lifted?
3. **One must-end pass on hearing a decision:** a flood of decisions; a pass that is running; a failing one; does the ordinary loop go on?
4. **257:** three tries: how long, what waits behind, sign-outs on the same connection.
5. **239:** blocks and closings with a stored request that the contract does not know: they succeed now and log a refused event: is anything of a person in that log?
6. **K2d:** `not_stored`, `unsure`, `busy`, `not_found`: is each true in every end (13 connection faults of the last review again)? Is `not_stored` EVER said when it was stored? A command process that never crashes raw.
7. **K2e:** the name's form (injection, length, capital letters), the default as before; can it ever point to a database that is not a test database?
8. Tests that were changed on purpose (README statements, expectations of `staff_store_failed`): is anything lost? Faults of your own, `--fsModuleCache=false`; prove that each has loaded.

**Checks:** `staff/**`, `auth/**`, `consent/**`, delivery, friends, talk, calls closing, the lock scans, typecheck, lint of the changed files. No full run (clean: 2864). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`; other agents run tests too.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `git checkout` of files, no `rm`/`mv`; every probe with a time limit. One test run at a time, at most 24 load threads. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-k2c-opus-r1/` at the ROOT of your folder, without links, tool output inside it; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if staff used it today. A finding's id must belong to the task of its file; `decision` stays null; status only `open`, `fixed`, `deferred` or `regressed`. Write each file as soon as its slice is done. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
