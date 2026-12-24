# Review: T-041 S7 P2d, P3f, P5e (three small follow-ups in the app's practice calls), fresh Opus

Yaarian is a friends-first calling app. One person asks another for a practice call. The app has: the joining in the call controller (P2), the asker's machine (P3), the machine of the person asked (P5); each passed its review with small open points. These three slices close them. They lie on three branches beside each other. Every switch is off. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` section 2 as far as needed and **section 10 whole**; the briefs `s7-p2d-brief.md`, `s7-p3f-brief.md`, `s7-p5e-brief.md`; the texts `pr-t041-s7-p2d-body.md`, `-p3f-body.md`, `-p5e-body.md` (claims to be checked); the open findings in `data/reviews/t041-s7-p2b-opus-r1.json`, `-p2c-opus-r1.json`, `-p3d-opus-r2.json`, `-p3e-opus-r2.json`, `-p5c-opus-r2.json`, `-p5d-opus-r2.json`, `-p5d2-opus-r2.json`, with their probes in `s7-p2b-opus-r1/`, `s7-p3-opus-r2/`, `s7-p5-opus-r2/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`; `git switch --detach <head>` for each, `npm run build:shared` once in `projects/yaarian`.

| Slice | Diff | New finding ids | Result file |
|---|---|---|---|
| P2d joining, take back | a6dbe3f0..c5b50ff5 | F-T-041-2316 to 2325 | `data/t041-s7-p2d-opus-r1.json` |
| P3f asker | e05d02ac..6f08f336 | F-T-041-2326 to 2335 | `data/t041-s7-p3f-opus-r1.json` |
| P5e asked person | 97c179c4..9c24f7f6 | F-T-041-2336 to 2345 | `data/t041-s7-p5e-opus-r1.json` |

Each file also has the status of its old points: 2271, 2283 to 2286; 2251 to 2255; 2296 to 2302.

**Look at**
1. Is each old point closed, without breaking another? Existing tests changed on purpose are named in the texts: right?
2. **P2d:** friends' calls the same (the random comparison `friendCompare` of round 1 once against the new head); `safetyOutbox.ts` was changed: does a refused block in a friend's call still show where it did? "Block" while connecting leaves no screen now. The take-back: one "End", the microphone and room quiet in every order, the promise always settles.
3. **P3f, 2251:** when can this phone still take the other phone's request for its own? Accepted: after two 503 in a row (they cannot be told from a hidden success). Anything else?
4. **P5e:** a refused block (`blockFailed`): cards come back rightly, and never for somebody who is blocked after all.
5. **Do the three fit together?** `silent`, `over`/`joinOver`, `takeBackPractice`, the pause after a refused join, the two lists for P4 and P6: the same words, the same meaning, nothing that one side expects and the other does not give.
6. Do the tests hold it? A few faults of your own, own jest cache folder for each.

**Checks:** the tests of `calls/**` and `practice/**`, typecheck, lint. No full app run.
**Commands:** short plain ones; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. No load on the computer beyond one test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-open-opus-r1/` at the root of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p3d-opus-r2.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the code were in use.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of each old point, new findings in one line each, your answers to 1 to 6, what you did not verify.
