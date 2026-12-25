# Review: T-053 K2 and K2b (staff suspend, ban, lift, preserve; the server tells the others), fresh Opus, round 1, CRITICAL

Yaarian is a friends-first calling app. Staff will act on reports with a command in a terminal; these are the functions under it. **The promise: nobody else can tell a suspension from a block, neither by what they see nor by when.** The suspended person keeps the sign-in and sees one screen. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"), `docs/threat-model.md`; D-491, D-498, D-503 in `ship/decisions.md`; the briefs `ship/reports/review-artifacts/T-053/k2-brief.md` and `k2b-brief.md`; `data/reviews/t053-k1-opus-r2.json` (the store beneath; its points 226 to 229 are open and known); the builder's texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/pr-t053-k2-body.md` and `pr-t053-k2b-body.md` (claims to be checked; doubts of the builder stand there).
**Decided while they were built:** talk requests end as `withdrawn_staff`; a ban is softened only by a lift; what changes nothing stores nothing and writes no line; the decision meets the living account of the same line; a lift gives nothing back.

**Your folder** is in my message: `git switch --detach 7c7fb6df`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| K2 | 4f9a1b98..8452e3f5 (4f9a1b98 joins `a405dccc` and `3fecd309`, both reviewed: is the join in `lock-sites.ts` a plain one?) | F-T-053-236 to 255 | `data/t053-k2-opus-r1.json` |
| K2b | 8452e3f5..7c7fb6df | F-T-053-256 to 270 | `data/t053-k2b-opus-r1.json` |

**Look hardest at**
1. **Can anybody else tell?** Compare a suspension, a ban and a block, letter for letter: every read and act of a friend, of somebody with an open request (both kinds, both directions), of the person in a ringing and in a running call, of a stranger who had seen the profile; answers, stored views, events, pushes, their order and time; also when the decision comes from a second process and when the person is lifted again a moment later, prolonged, banned from suspended. The builder did not compare events for the person in a call: do it. Known and accepted: a friend sees somebody vanish and, after a lift, come back.
2. **The suspended person:** keeps the sign-in, is told by the status route, nothing goes on or comes back.
3. **Decision and line:** always both or neither, also with a lost answer to the COMMIT, a broken connection, a budget that is spent. `busy` only when nothing can have been stored; is a doubtful end ever reported as done or as busy?
4. **The living account:** a replacement at every moment (before, between, after the keys), several in a row, no line, a closed account without a successor, an id of another kind.
5. **K2b, the channel:** who can write to it, and what can a false message do (unknown, open, foreign ids, a flood, a huge or broken payload)? Is anything sent to somebody whom a block would not tell, or twice, or before the commit? The LISTEN connection breaks and comes back; the session revocations on the same connection are as safe and as quick as before (`auth/revocations.ts`).
6. **Locks:** order and deadlocks beside a friend request, a ring, a block, a registration, a closing, the must-end loop, another decision; `busy` for a held report row (`preserve`), which the builder did not try.
7. **Logs:** does any say that somebody was suspended, or by whom?
8. Do the tests hold it? Faults of your own, `--fsModuleCache=false`; prove that each has loaded. A test helper lies in `src/staff/decide-command.ts`: harmful there (the built server, the image)?

**Checks:** `staff/**`, `auth/**`, delivery, friends, talk, calls closing, lock scans, typecheck, lint of the changed files. No full run (clean: 2837). `--maxWorkers=3 --testTimeout=15000 --hookTimeout=30000`; one other agent runs server tests.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no backtick, no `xargs`, no variable in a redirect, no `git checkout` of files, no `rm`/`mv`; every probe with a time limit. One test run at a time, at most 24 load threads. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-k2-opus-r1/` at the ROOT of your folder, without links; leave it until I write that my copy is made (caches in `cache/`, copies of source in `copies/`). Databases and schemas that you make carry your own prefix and are dropped by you, by full name. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details in result files.
A BLOCKER or MAJOR needs a saved reproduction. Rate as if staff used it today. Write each file as soon as its slice is done, in the form of `data/reviews/t053-k1-opus-r1.json`. Do not stop for a read-back: start, and finish with a verdict for each slice, new findings in one line each, your answers, what you did not verify.
