# Review round 2: T-053 S9b and S9c (words in a report, the fixes; one call layout), fresh Opus

Yaarian is a friends-first calling app. The report form got a field "What happened? (optional)". Round 1 at `d9eec346`: FAIL (F-T-053-41: words typed in a chat or on a profile were lost when that person rang and the ended call was closed), six MINOR. S9b is the fix pass (delta review, `docs/review-protocol.md`). S9c gives friends' calls the layout of practice calls (everything scrolls, the buttons stay at the bottom), so that the form has room: decided by the orchestrator. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t053-s9-opus-r1.json`; under `ship/reports/review-artifacts/T-053/`: `s9-brief.md`, `s9-fix1-brief.md`, the texts `pr-t053-s9b-body.md` (with a table of every "Close") and `pr-t053-s9c-body.md` (claims to be checked), round 1's probes and faults `s9-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra`: `git switch --detach 7f0efd17`, `npm run build:shared` in `projects/yaarian`. Leave `projects/yaarian/scripts/zz-debug.test.ts` alone.

| Slice | Diff | New finding ids | Result file |
|---|---|---|---|
| S9b | d9eec346..b210ad8f | F-T-053-61 to 75 | `data/t053-s9b-opus-r2.json` |
| S9c | b210ad8f..7f0efd17 | F-T-053-96 to 105 | `data/t053-s9c-opus-r1.json` |

Status of 41, 43, 44, 46, 47 in the first file, of 42 and 45 in the second.

**Look at**
1. **41:** the table of every "Close": complete and true? Words typed anywhere survive a ring, a missed call, an answered one; they still go when they were sent, at "Close" of their own form, at sign-out.
2. **43:** a report is never dropped silently, never sent twice without the person knowing, never the wrong version; the builder counts another category to the same place as a newer version: right?
3. **44:** thanks come once, for the right person, also late.
4. **S9c, today's call screen:** ring, accepting, in the call, the ended screen, the Block box, a failed block, the other person missing: everything still there, in the right order for a screen reader, "End call" reachable with one tap at the largest type and with the keyboard up; double taps; both platforms (read React Native's source where needed).
5. Old expectations changed on purpose are named in the texts: right, nothing weakened?
6. A few faults of your own, own jest cache folder for each; round 1's that stayed green.

**Checks:** the tests of the form, safety, `SignedInApp`, the call screens, chat, typecheck, lint. No full app run (the orchestrator runs it at this head).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-s9-opus-r2/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
A BLOCKER or MAJOR needs a saved reproduction. An account limit may be near: write each file as soon as its slice is done. Do not stop for a read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers to 1 to 6, what you did not verify. Keep it short.
