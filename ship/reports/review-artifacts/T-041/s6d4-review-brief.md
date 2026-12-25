# Review round 2: T-041 S6d4 (fixes for S6d2, and the last small points of the server part), fresh Opus

Yaarian is a friends-first calling app; practice calls on the server are switched off. Round 1: S6d1, S6e2, S6d3 PASS; S6d2 FAIL because the README's list of conditions for switching on forgot two (F-T-041-2439). You look at the fix commits against the findings (`docs/review-protocol.md`, delta review). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t041-s6d1-opus-r1.json`, `-s6d2-`, `-s6e2-`, `-s6d3-`; `ship/reports/review-artifacts/T-041/`: `s6d4-brief.md`, `pr-t041-s6d4-body.md` (claims to be checked), `pr-t041-s6d3-body.md`, `t041-s6-design.md` section 11, `s6-end-opus-r1/`; D-276, D-481 in `ship/decisions.md`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra`: `git switch --detach 10c9219c`, `npm run build:shared` in `projects/yaarian`. Leave `scripts/zz-debug.test.ts` alone. **Diff:** `d4d34c3b..10c9219c` (about 140 lines).

**Result:** `data/t041-s6d4-opus-r2.json`, new findings F-T-041-2516 to 2525, with the status (fixed, not-fixed, regressed) of 2431, 2439, 2440, 2446, 2453, 2454, 2455.

1. The README's list against section 11, row by row: is every condition there with the right meaning, the user's own yes last, nothing said to be done that is not?
2. The SQL of the README: right for an operator, also a second time and with old rows; does the test run what the README says, or a copy that can drift away?
3. 2453: is a half run again only for a holder from outside? Can the sampling (every 50 ms) turn a right run red or a wrong one green?
4. One or two faults of your own.

**Checks:** `talk/readme.test.ts`, `talk/accept-beside.test.ts`, `talk/whole-way.test.ts`, the lock scans, typecheck. No full suite.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s6d4-opus-r2/` at the root of your folder; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
Do not stop for a read-back: start, and finish with the verdict, the status of each old finding, new findings in one line each, what you did not verify. Keep it short.
