# Review: T-041 S6e1-0 and S6e1 (my own switch "practice requests"), fresh Opus, round 1

Yaarian is a friends-first calling app. On the server one person can ask another for a practice call (switched off). Somebody who does not want to be asked gets a switch of their own: off means that new requests are stored but never shown to them, and the asker cannot tell it from no answer. You wrote none of it. CRITICAL (`packages/shared/**`, `talk/**`).

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s6-design.md` sections 3, 5, 8, 9, 11 (S6e1), 12, 13; the brief `s6e1-brief.md`; the text `pr-t041-s6e1-body.md` (claims to be checked); `data/reviews/t041-s6f-opus-r1.json`; D-407, D-470 in `ship/decisions.md`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`: `git switch --detach 00a94fb6`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| S6e1-0 contract (written by the orchestrator: look at it as strictly as at anybody's) | 01622cff..6dce19fb | F-T-041-2236 to 2240 | `data/t041-s6e1-0-opus-r1.json` |
| S6e1 | 6dce19fb..00a94fb6 without the merged S6f (`cad928ee`, reviewed) | F-T-041-2241 to 2250 | `data/t041-s6e1-opus-r1.json` |

In the second file also the status of 2126, 2127, 2128.

**Look at**
1. **The contract:** is every sentence of the two comments true of the code, and is anything missing that the app will need? What does an app or server of an earlier commit do with the new field?
2. **The asker learns nothing:** reply, event, reads, end, time, limits, a second try; for strangers and for friends; also when the switch changes while a request waits or is open.
3. **The write:** one UPDATE without the account key, unlike the call settings: beside a closing, a create that is reading the facts, a second device. Right, and is the lock scan satisfied for the right reason?
4. **The migrations 032 and 033:** locks in a running server, an old server beside the new schema, a second run, the order.
5. **Off and everything else:** friends' calls ring; a shown request stays; the accept does not care; own state for a barred person; a new account starts with on.
6. **The merge** `0509139c`: nothing lost in `config.ts` or elsewhere. Then the trial merge of `10470d80` (the yes) with this head: say what conflicts and how it must be solved.
7. A few faults of your own, planted while loading, with `--fsModuleCache=false`.

**Checks:** `talk/**`, the shared package's tests, the lock scans, the migration tests, typecheck. No full backend suite (clean at this head, 2442). One test run at a time, no load; another reviewer tests in the same database (t-041-197-review-astra): repeat alone what turns red beside another run.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s6e1-opus-r1/` at the root of your folder; leave it there, I copy it first. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s6f-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction.
Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 7, what you did not verify.
