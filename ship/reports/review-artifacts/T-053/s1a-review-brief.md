# Review: T-053 S1a (a suspended person keeps the sign-in, server half of F-T-033-207), fresh Opus, round 1

Yaarian is a friends-first calling app. Until now the server answered 401 to a suspended or banned account, and the app erases its key at our own 401: a suspension cost the person the account for good. Now such a request gets 403 `suspended`; 401 only means that this sign-in is over. CRITICAL (`auth/**`). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; `ship/reports/review-artifacts/T-053/s1a-brief.md`, `pr-t053-s1a-body.md` (claims to be checked); D-407, D-444, D-491 in `ship/decisions.md`; T-048's design on closing (`ship/reports/review-artifacts/T-048/design.md`), as far as it touches sessions.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-astra`: `git switch --detach 67d8a90f`, `npm run build:shared` in `projects/yaarian`. Files of others in `data/` stay. **Diff:** `650adb59..67d8a90f`. **Findings:** F-T-053-76 to 95, result `data/t053-s1a-opus-r1.json` (form as `data/reviews/t041-s6c1a-opus-r1.json` in the main checkout; `decision` null).

**Look hardest at**
1. **Can anybody get further than before?** A suspended, banned or closed account through every route, method and socket; the two that are allowed (renewal, sign-out): what can somebody do with them for a year?
2. **Can anybody learn a status?** With a guessed, old, foreign or run-out key; by the time of an answer; on routes without a sign-in; from another person's side.
3. **The second look in the error handler:** which requests carry the mark, can one get it that never signed in, or a wrong account's; what when the look itself fails, hangs or meets a full pool (it runs just when the database may be in trouble); a reply that has already been sent; an error of another kind at the same moment.
4. **401 where it must stay 401:** a deleted session, a run-out one, a replaced account, `delivery.ts`, an accepted call's session (D-112). Would today's app now keep a dead key somewhere for ever?
5. **The 22 places and their scan:** does it really find a new one, also in a new file or with another way of writing it? Is each changed expectation of an old test right?
6. **Today's app and an older app** at 403, 503 and a closed socket: what does the person see, does anything run hot (the renewal about every 16 seconds)?
7. A few faults of your own, planted while loading, with `--fsModuleCache=false` (give each fault its own plugin name: Vitest 5 caches by it).

**Checks:** `auth/**`, the new tests, the changed old ones, the lock scans, typecheck. No full backend suite (clean at this head, 2657). One test run at a time, no load.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-s1a-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in the result file.
A BLOCKER or MAJOR needs a saved reproduction. An account limit may be near: write the file early and add to it. Do not stop for a read-back: start, and finish with the verdict, one line for each finding, your answers to 1 to 7, what you did not verify.
