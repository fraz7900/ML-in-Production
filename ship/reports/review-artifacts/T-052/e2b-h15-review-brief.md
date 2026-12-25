# Review: T-052 E2b (the closing function made safe for its callers) and T-051 H15 (no connection is kept after an upgrade that did not happen), fresh Opus, round 1

Yaarian is a friends-first calling app. E2 took the closing of an account into one function and passed with six MINOR points; E2b closes them before a staff command and a deletion use it (CRITICAL, `auth/**`). H15 closes the last known way in which a stranger, without a sign-in, leaves a connection on the server for good. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; the briefs `ship/reports/review-artifacts/T-052/e2b-brief.md` and `T-051/h15-brief.md`; `data/reviews/t052-e2-opus-r1.json` (61 to 66) and `t051-h12a-opus-r2.json` (121); probes in `ship/reports/review-artifacts/T-052/e2-opus-r1/` and `T-051/h12a-opus-r2/` (use them again); the builders' texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data/pr-t052-e2b-body.md` and `t-039-202-review-astra/data/pr-t051-h15-body.md` (claims to be checked).
**Decided while they were built:** the account key is proven by a type (`AccountKey`) bound to its transaction; `wait` is refused under every lock budget. H15 keeps the wrap around `app.routing` and adds listeners, because the listener alone left a connection for the 72 s of the keep-alive; the listener stays during the close.

**Your folder** is in my message; `npm run build:shared` in `projects/yaarian` after each switch.

| Slice | Diff | Old points | New ids | Result file |
|---|---|---|---|---|
| E2b | ee828a18..a405dccc | F-T-052-61 to 66 | F-T-052-81 to 95 | `data/t052-e2b-opus-r1.json` |
| H15 | 7d86b119..aecfa7a5 | F-T-051-121 | F-T-051-131 to 140 | `data/t051-h15-opus-r1.json` |

**Look hardest at**
1. **E2b, the proof:** can a later builder, by an ordinary mistake, close an account without its lock, with the key of another account or of another transaction, or after the lock was let go (a savepoint, a client used again by the pool)? What does the compiler say, what the check at run time, what nothing?
2. **E2b, "suspension over":** by the clock of the database, in the closing statement itself; banned, lifted, prolonged, closed or suspended anew during the wait; what is left behind when nothing matched (the sign-ins).
3. **E2b, the replacement is unchanged:** old against new on the wire, as round 1 did it; the one value that is text now.
4. **E2b, budgets:** the mark in `budget.ts`: every way to a budgeted client, also one that goes back to the pool and is used again without a budget (does the mark stay on it?).
5. **H15:** raw sockets again, more kinds: two and more requests in one packet in every order, a slow body before the upgrade, a request that never ends before the upgrade, an upgrade after an answer that is still going out, HTTP/1.0, `CONNECT`; with the server's real keep-alive; during and after `app.close()`. How many connections does the server hold afterwards, and for how long? Is an ordinary client or a real WebSocket ever cut, also one that opens right after another request on the same connection?
6. **H15, cost:** what one connection can make the server keep (listeners, timers, memory); 1,000 of them.
7. Do the tests hold it? Faults of your own, `--fsModuleCache=false`; prove that each has loaded.

**Checks:** the slices' tests, `auth/**`, lock scans, events and closing, typecheck, lint of the changed files. No full run (clean: E2b 2747, H15 2715). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`; one other agent runs server tests.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `rm`/`mv`; every probe with a time limit. One test run at a time. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t052-e2b-opus-r1/` at the ROOT of your folder, without links; leave it until I write that my copy is made (caches in `cache/`, copies of source in `copies/`). Databases and schemas that you make carry your own prefix and are dropped by you, by full name. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. A finding's id must belong to the task of its file. Write each file as soon as its slice is done, in the form of `data/reviews/t052-e2-opus-r1.json`. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
