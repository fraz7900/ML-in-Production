# Review: the open chat of somebody who is gone, and the points of deleting (T-052 A7b1, A7b2), fresh Opus, round 1

Yaarian is a friends-first calling app. The second reviewer (Astra) found that an open chat stays on the screen after the friend has deleted the account or blocked (F-T-052-252, BLOCKER, older code), and, in the screens for deleting an account, guards that a correction of the phone's clock lifts (F-T-052-261, MAJOR) and an unknown end that a suspended person never reads (F-T-052-271, MAJOR). Two builders repaired them. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`; D-345, D-522 to D-524 in `ship/decisions.md`; the brief `ship/reports/review-artifacts/T-052/a7b-fix-brief.md`; Astra's results `data/reviews/t052-e9a-astra-r1.json`, `t052-e9b1-`, `t052-e9b2-`, `t052-e9c-`, `t052-e9d-astra-r1.json`, `t053-s2b-astra-r1.json`; its probes `ship/reports/review-artifacts/T-052/astra-a7b/`; the builders' texts (claims to be checked) `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-194-review-opus/data/pr-t052-a7b1-body.md` and `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-astra/data/pr-t052-a7b2-body.md`.
**Your folder** is in my message. The slices stand on different bases: `git switch --detach` to the head you are judging, then `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| A7b1 | f6128ce2..70df9162 | F-T-052-252 | F-T-052-286 to 300 | `data/t052-a7b1-opus-r1.json` |
| A7b2 | 39b4afe8..b8a857b1 | F-T-052-251, 253, 261 to 263, 266, 271 to 273, 281, F-T-053-441 | F-T-052-301 to 320 | `data/t052-a7b2-opus-r1.json` |

A7b1 has 578 added lines, over the target of about 400; it stays whole (D-524). That is not a finding.

**Look hardest at**
1. **252:** every order of: a deletion, a block, a suspension, a lift, an unblocking, a new friendship with the same person; the socket lost and back; the app away and back; answers late, lost, out of order, from an older read. Never does a chat close whose friend is still there; never does one stay after a read that says the friend is gone. Does a sentence, a moment or a difference between screens tell WHICH of deletion, block or suspension it was?
2. What of the other person stays in memory, on the screen or in a hint after the closing: name, messages, a draft, a box for a failed report. A report that is being written can still be sent, and reaches the right person.
3. More requests: how many does each return and each reconnection send now, with 200 friends, several pages of search and the open chat? Can this become a storm when a thousand phones come back at once?
4. **261, 262:** go through every place with the guard yourself. The clock of the phone set forward and back, the app asleep inside the half second, a touch that begins before and ends after, one that is dragged away, two fingers, a screen reader's activation. Is a needed button ever dead for longer?
5. **271, 253, 272:** the unknown end of a deletion: on every screen, after a call, after a restart of the app; the clearing that never finishes; "Not now" in every copy.
6. **266, 273:** nothing beneath a cover speaks; what was silent is said when it is seen, once.
7. **251:** the new sentences: true against `packages/shared` (contract `0d21de63`) and the server, and simple.
8. Older tests that were changed on purpose: is anything of value lost? Faults of your own, an own cache folder for each, each proven loaded.

**Checks:** the touched tests and their neighbours, typecheck, lint. No full app run (clean: 3574 and 3633). At most 4 workers, one run at a time.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. Scratch only in `data/t052-a7b-opus-r1/` at the ROOT of your folder, without links; leave it until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Points of another task than the file's go into its summary. No read-back: start, and finish with a verdict for each slice, the status of Astra's points, new findings in one line each, your answers, what you did not verify.
