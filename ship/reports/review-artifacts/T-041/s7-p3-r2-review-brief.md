# Review round 2: T-041 S7 P3, the fixes (the asker's machine), fresh Opus

Yaarian is a friends-first calling app. One person asks another for a practice call and waits; the other may say yes, "not now" or nothing. The thinking part of the asker's app is one pure function. Round 1: P3a PASS, P3b FAIL (F-T-041-2151), P3c FAIL (F-T-041-2161). You look at the fix commits against the findings of round 1 (`docs/review-protocol.md`, delta review). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t041-s7-p3a-opus-r1.json`, `-p3b-`, `-p3c-`; the fix brief `ship/reports/review-artifacts/T-041/s7-p3-fix1-brief.md`; the plan `t041-s7-screens-design.md` there: sections 2.1, 10; the texts `pr-t041-s7-p3d-body.md`, `-p3e-body.md` (claims to be checked); round 1's simulation, probes and faults in `s7-p3-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design`: `git switch --detach e05d02ac`, `npm run build:shared` in `projects/yaarian`. Files of others stay.

| Slice | Diff | Result file |
|---|---|---|
| P3d behaviour | 3a3ff4c1..21df3ae1 | `data/t041-s7-p3d-opus-r2.json` |
| P3e simulation, fault tests, list for P4 | 21df3ae1..e05d02ac | `data/t041-s7-p3e-opus-r2.json` |

New findings: F-T-041-2251 to 2270. In the first file also the status (fixed, not-fixed, regressed) of 2141 to 2144, 2151 to 2155, 2161 to 2165.

**Look at**
1. **2161:** can this phone still, by any way, join, end or cancel a request of the asker's other phone that it has met before? (A request never met, with the same three choices: accepted limit.)
2. **2151:** always an end after a yes, for every way in which a join can fail or never answer; "End" exactly once and only by the 25 s safety net (after `joinOver` the call controller has sent it).
3. Run round 1's simulation against the new head, with other seeds than those in the test, both runtimes (sensible and to the letter).
4. Did a fix break something else? Existing tests changed on purpose are listed in P3d's text: right, and nothing weakened beyond them?
5. **The list for P4:** could you build the runtime from it? Two points are decided by the orchestrator and come with P4, not findings: when `joinPractice` returns false because the phone is busy, P4 tries again for up to 10 s when the slot becomes free, then sends the one "End" and hands in `joinOver`; at sign-out P4 waits up to 5 s for an open POST and cancels what it learns.
6. The simulation as a test: does it hold its promises (plant round 1's faults), is it steady and quick?

**Checks:** the machine's tests, typecheck, lint. No full app run (clean at this head).
**Commands:** short plain ones; read with your read tool, not `sed`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p3-opus-r2/` at the root of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p3b-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the machine were in use.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of each old finding, new findings in one line each, your answers to 1 to 6, what you did not verify.
