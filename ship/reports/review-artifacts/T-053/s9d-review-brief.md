# Review round 2: T-053 S9d (the call layout and the report words, the last fixes), fresh Opus

Yaarian is a friends-first calling app. The report form has a field for words; friends' calls got the layout of practice calls (S9c). Round 1 of S9c: FAIL (F-T-053-96: the keyboard stayed open and covered the call's buttons when a friend rang while somebody typed in the panel over a practice card). S9d is its fix pass, with the last small points of S9b (delta review, `docs/review-protocol.md`). You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; `data/reviews/t053-s9b-opus-r2.json`, `-s9c-opus-r1.json`; `ship/reports/review-artifacts/T-053/s9c-fix1-brief.md`, `pr-t053-s9d-body.md` (claims to be checked), the last reviewer's reproductions and faults `s9-opus-r2/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra`: `git switch --detach e68091c5`, `npm run build:shared` in `projects/yaarian`. Leave `projects/yaarian/scripts/zz-debug.test.ts` alone. **Diff:** `7f0efd17..e68091c5`. **New findings:** F-T-053-106 to 115, result `data/t053-s9d-opus-r2.json`, with the status of 61 to 65, 96, 97, 98.

**Look at**
1. **96:** the keyboard closes for every way in which a call's screen can come, from every place where somebody can type; and it does not close when no call comes, or a second time while somebody types in the call's own form.
2. **97:** half a second in which the call's buttons take no tap, at each new state: can a ring that is answered late, a short ring, or a quick real "End call" be lost? Is the rule the same for practice calls? Does a stray tap still get through somewhere?
3. **61, 62:** after a report was sent for certain, are its words really nowhere in memory (also not in a closure, a map, a notice)? Can a report now be lost, or stored twice?
4. **63:** words typed on an outgoing call before it has an id are kept at "Close": do they appear anywhere they should not?
5. Tests changed or replaced: right, nothing weakened? A few faults of your own, own jest cache folder for each; the last reviewer's that stayed green.

**Checks:** the tests of the form, safety, the call layer, `SignedInApp`, typecheck, lint. No full app run (clean at this head, 3183).
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t053-s9d-opus-r2/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in the result file.
A BLOCKER or MAJOR needs a saved reproduction. An account limit may be near: write the file early. Do not stop for a read-back: start, and finish with the verdict, the status of the old points, new findings in one line each, your answers to 1 to 5, what you did not verify. Keep it short.
