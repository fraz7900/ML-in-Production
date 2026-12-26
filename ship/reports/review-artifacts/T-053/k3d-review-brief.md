# Review: the staff screens repaired, and the bio at the server (T-053 K3d1, K3d2, T-055 b1), fresh Opus

Yaarian is a friends-first calling app. One person reads reports in a terminal and decides about people. Round 1 failed three slices of that command on one MAJOR each (F-T-053-442, 461, 476); K3d1 and K3d2 repair them and the small points (by another model, Gemini). T-055 b1 brings a short bio and the question of a friend request to the server (CRITICAL `safety/**`). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `docs/threat-model.md`; in `ship/decisions.md` D-345, D-491, D-498, D-503, D-515, D-521, D-523, D-534, D-536; the briefs `ship/reports/review-artifacts/T-053/k3d-brief.md`, `T-055/b1-b2-brief.md` (only slice 1), `tasks/T-055.md`; the results `data/reviews/t053-k3a3-opus-r2.json`, `t053-k3b1-opus-r1.json`, `t053-k3b2-opus-r1.json`, `t053-k2f-opus-r2.json`; probes `T-053/k3-opus-r1/` (use them again: `stale`, `histories`, `sentences`, `terminal`); the builders' texts `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/data/pr-t053-k3d1-body.md`, `pr-t053-k3d2-body.md`, `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-205-review-opus/data/pr-t055-b1-body.md` (claims to be checked).
**Your folder** is in my message: `git switch --detach` to the head you judge, `npm run build:shared` in `projects/yaarian` each time. Own test database `YAARIAN_TEST_DATABASE=yaarian_k3dopus_test` (you drop it by its full name).

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| K3d1 | 15a85acf..546a5a90 | F-T-053-442, 461, 476 (MAJOR), 477, 478, 480 to 482 | F-T-053-546 to 555 | `data/t053-k3d1-opus-r1.json` |
| K3d2 | 546a5a90..181c69bc | F-T-053-462 to 468, 479, 483, 484, 491 | F-T-053-556 to 570 | `data/t053-k3d2-opus-r1.json` |
| T-055 b1 (CRITICAL) | 7469e817..6296d1a4 (with the plain merges of cbc54ab7 and 78f44b52, the contract, reviewed by somebody else) | the brief | F-T-055-81 to 95 | `data/t055-b1-opus-r1.json` |

**Look hardest at**
1. **476:** nobody decides on anything else than what stands on the screen: every change between list, confirmation, typed word and commit (a second reader, the person deletes, registers anew, a lift, a ban, another reason, a new end, the same reader in two windows), for suspend, ban, lift, preserve, close. After `changed` nothing is stored and nothing loops. And the other side: is `changed` ever said although nothing that matters changed, so that a reader cannot act at all?
2. **442:** the friendship in every history (deleted while suspended, a line of three accounts, unfriended before the closing).
3. **461:** the real command in tmux: Ctrl-C, Ctrl-D, Ctrl-Z, end of input, an error, the lost connection: what is left on the screen and in the scrollback?
4. **Sentences:** random histories against what is stored, as in round 1; the words that the person reads in the app beside each reason; one act, one line in the log.
5. **The bio at the server:** who sees it (blocked, blocking, suspended, deleted, no profile, a stranger), in every route that gives a card, and in none that should not; missing key, `null`, text; an old bio that today's rules refuse; a thousand changes; a bio in a log or an error; the copy with a report at the same moment as a change, a deletion, a second report; what stays with a preserved report.
6. **The opener:** requests that cross, accepted twice, unfriended and friends again, blocked; both sides; never for a hello; in every place that gives a friendship.
7. **Migration 040** on a filled database: locks, time, the version before it running beside the new columns.
8. Faults of your own, `--fsModuleCache=false`, each proven loaded.

**Checks:** `src/staff/**`, profiles, friends, `safety/**`, migrations, the lock scans, typecheck, lint of the changed files. No full run. One test run at a time, at most 2 workers: the computer is short of memory. Scratch only in `data/t053-k3d-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end (not the Monitor tool); a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `line` is one number; `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Only ids of the file's own task. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
