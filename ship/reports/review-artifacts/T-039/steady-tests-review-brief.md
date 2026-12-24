# Review: T-039, two unsteady tests of the phone tools and one tool fault, fresh Opus

The phone-call tools start helper programs (LiveKit, a delay in the network) for a call between two phones. Two of their tests failed now and then on a busy computer. One had a real cause in the tool: after an abort, a child that ignores SIGINT could be left running.

**Read:** `docs/review-protocol.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) the text `ship/reports/review-artifacts/T-039/pr-t039-steady-kill-group-body.md` (claims to be checked); F-T-039-886 and 887 with `rg` in `data/reviews/` for what the test must hold.
**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra`: `git switch --detach 245dc322`. Files of others stay (`projects/yaarian/data/phone-runs`, `node_modules/.vitest-cache`).
**Diff:** `9338b127..245dc322`. **Findings:** F-T-039-1961 to 1975, result `data/t039-steady-opus-r1.json` (form as `data/reviews/t041-s6f-opus-r1.json`; `decision` null).

**Look at**
1. `phone-test-servers.ts`: it now returns only when the process group is gone, 10 s at most, then "not ok". Can it signal or wait for a process that is not its own (a reused group number)? Can it hang the tool, or turn a good run into a bad one? What do its callers do with "not ok"?
2. Do the changed tests still hold what they held (886, 887; the raised delay), and are they steady for the reason given, not only luckier?
3. Is anything that the user's two reserved folders use changed in its meaning? (They stay at their own commits: `bc3d5623`, `0e59cda3`; read only with `git diff`, never open or touch `t-039-201-review-opus` and `t-039-s4-3-computer`.)
4. Two or three faults of your own.

**Checks:** the two test files and their neighbours, typecheck and lint of scripts. **No load on the computer** (one run at a time; make a slow step slow on purpose instead). No phone, emulator, LiveKit or container; stop only processes that your own test has started.
**Commands:** short plain ones; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t039-steady-opus-r1/` at the root of your folder; leave it there, I copy it first. No tracked file is changed; no fetch, install, push or pull request.
Do not stop for a read-back: start, and finish with the verdict, one line for each finding, your answers, what you did not verify.
