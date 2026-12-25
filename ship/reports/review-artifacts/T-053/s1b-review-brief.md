# Review: T-053 S0 and S1b (a person's own account status), fresh Opus, round 1

Yaarian is a friends-first calling app. A suspended person keeps the sign-in since S1a (reviewed, PASS). Now the server can say until when the suspension lasts and why, in broad words, to that person only. Nobody can be suspended yet except by SQL, and that is forbidden until all parts are in (D-491). CRITICAL (`packages/shared/**`, `auth/**`). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; `data/reviews/t053-s1a-opus-r1.json`; `ship/reports/review-artifacts/T-053/s1b-brief.md`, `pr-t053-s1b-body.md` (claims to be checked), `s1a-opus-r1/`; D-407, D-480, D-491 in `ship/decisions.md`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra`: `git switch --detach 30dc09c6`, `npm run build:shared` in `projects/yaarian`. Files of others in `data/` stay.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| S0 contract (written by the orchestrator: look at it as strictly as at anybody's; may it land alone, D-480?) | 67d8a90f..b30d7248 | F-T-053-116 to 120 | `data/t053-s0-opus-r1.json` |
| S1b | b30d7248..30dc09c6 | F-T-053-121 to 130 | `data/t053-s1b-opus-r1.json` |

In the second file also the status of 76, 77, 78.

**Look at**
1. **The contract:** is every sentence of its comments true of the server, and enough for the app's screen? An older app or server with it.
2. **Who can read it:** only the person; what does an active, a barred, a closed account, a wrong or run-out key get; can the word or the time tell somebody who reported them, or warn in a grave case?
3. **Migration 035:** its lock on `accounts` in a running server, NOT VALID and what that leaves open, an old server beside the new schema, every way in which today's code or the README's SQL changes `status` (closing, replacing, ban, lift): does the new check refuse something that must work?
4. **The second look's own second (76):** can it pile up when the database is in trouble; is a 503 or 401 still right in every case?
5. **77 and 78:** do the two tests really find a new route and a new way of writing a 401?
6. A few faults of your own, planted while loading, with `--fsModuleCache=false` and an own plugin name for each.

**Checks:** the shared package, `auth/**`, the migration tests, the lock scans, typecheck. No full backend suite (clean at this head, 2669). One test run at a time, no load.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-s1b-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
Form of the result files as `data/reviews/t053-s1a-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. An account limit may be near: write the files early. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify. Keep it short.
