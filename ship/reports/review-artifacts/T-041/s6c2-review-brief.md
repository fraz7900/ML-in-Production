# Review: T-041 S6c1c and S6c2 (open points of the yes, and the yes beside everything else), fresh Opus, round 1

Yaarian is a friends-first calling app. On the server one person can ask another for a practice call; a yes makes exactly one call. The yes passed its review with ten small points (S6c0, S6c1a, S6c1b). S6c1c closes them; S6c2 is the test of the yes beside cancel, "not now", sweeps, blocks, closings, sign-outs, creates and a friend's ring. All of it is switched off. CRITICAL (`talk/**`). You wrote none of it.

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s6-design.md` sections 5, **9**, 10, 12 tests 7, 8, 10b, 13; the brief `s6c2-brief.md`; the texts `pr-t041-s6c1c-body.md`, `pr-t041-s6c2-body.md` (claims to be checked); `data/reviews/t041-s6c0-opus-r1.json`, `-s6c1a-`, `-s6c1b-`; the earlier reviewer's probes and faults `s6c-opus-r1/`, the author's `s6c2-author/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra`: `git switch --detach 10470d80`, `npm run build:shared` in `projects/yaarian`. Leave `scripts/zz-debug.test.ts` alone.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| S6c1c | 01622cff..3f63486f | F-T-041-2176 to 2187 | `data/t041-s6c1c-opus-r1.json` |
| S6c2 | 3f63486f..10470d80 | F-T-041-2188 to 2200 | `data/t041-s6c2-opus-r1.json` |

In the first file also the status of 2044, 2061, 2071 to 2075, 2086 to 2089.

**Look at**
1. **The 3 s limit of the yes:** what is left behind when it strikes at each step (before the INSERT, after it, at the COMMIT); is a 503 ever sent for a yes that was stored, and what does the app's repeat then do; do a block and a closing behind it get stored?
2. **2087, 2088, 2074:** right, also beside each other.
3. **S6c2: do the forced orders really happen** (seen in `pg_locks`, not only hoped for), and does each test fail for the reason that it names? Is an order of design section 9 missing, with a closing, several closings, a create of either, a friend's ring in every role?
4. **Steadiness in CI:** forced orders must finish inside the 3 s; the builder saw the set-up of `accept.test.ts` pass its 30 s limit when other suites ran. How likely is a red run on a slow machine, and what would you change?
5. Two behaviours that the builder names: behind a closing the closed person's own yes answers `conflict`, not 401; a create of the asker beside their own yes answers `conflict`. Right by the design, and harmless?
6. A few faults of your own, planted while loading, with `--fsModuleCache=false`.

**Checks:** the two test files, `talk/**`, the lock scans, typecheck. No full backend suite (clean at this head, 2479). One test run at a time, no load on the computer.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s6c2-opus-r1/` at the root of your folder; leave it there, I copy it first. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s6c1a-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify.
