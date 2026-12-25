# Review: T-041 S7 P10c (fix pass, round 2), the joined trunk, and P12 (round 1), fresh Opus

Yaarian is a friends-first calling app. One person asks another for a practice call from a profile; the other sees a card. The server part and all slices of the app are built and now joined; every switch is off. P10b failed round 1 because a card whose time ran out under the open "Report or block" panel was drawn dead (F-T-041-2598); P10c is its fix pass. P12 is a test: two real app runtimes against a real server. You wrote none of it.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); `data/reviews/t041-s7-p10b-opus-r1.json`, `-p11-opus-r1.json`; under `ship/reports/review-artifacts/T-041/`: the plan `t041-s7-screens-design.md` sections 2.2, 3, 4, 6.1 row P12, 10; the briefs `s7-p10b-fix1-brief.md`, `s7-p12-brief.md`; the texts `pr-t041-s7-p10c-body.md`, `pr-t041-practice-trunk-body.md`, `pr-t041-s7-p12-body.md` (claims to be checked); round 1's probes `s7-p10b-opus-r1/`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design`; `git switch --detach <head>`, `npm run build:shared` in `projects/yaarian`. Files of others stay (also `projects/yaarian/data/t041-s7-p3-opus-r2`).

| Part | Diff | New finding ids | Result file |
|---|---|---|---|
| P10c (delta review) | 05c11521..0cee0ccf | F-T-041-2691 to 2705 | `data/t041-s7-p10c-opus-r2.json` |
| Trunk: only the joining | the merge commits up to `05c11521` (`git log --merges --first-parent`), parents `ba3b82bb`, `6edba0a5`, `45b495f5`, `494108ec` | F-T-041-2671 to 2680 | `data/t041-practice-trunk-opus-r1.json` |
| P12 | 05c11521..ec8b19dc | F-T-041-2681 to 2690 | `data/t041-s7-p12-opus-r1.json` |

In P10c's file also the status of 2590 to 2592 and 2598 to 2600. Write each file as soon as its part is done, in this order.

**Look at**
1. **2598:** closed for everything that covers a card today (ring, call, "Connecting", text, panel, app in the back), one after the other and two at once? Is a living request hidden for good by the new word?
2. **2599, 2590 to 2592:** right, and friends' panels and calls as before?
3. **The joining:** does each resolved conflict keep the promises of both sides (Android's back button; the failed tap; the tests of both sides)? Did a merge lose a line of any slice, in code or tests? Compare each slice's changed files with the trunk.
4. **P12:** does the script really use the app's own runtimes, or copies that can drift; is practice switched on only in its own database; does it delete anything in Redis or Postgres that is not its own; does it fail when it should (a fault of yours in the app and one in the server's answer); is it steady?
5. Do the tests hold what the texts promise? A few faults of your own, own jest cache folder for each.

**Checks:** the slices' tests and their neighbours, `SignedInApp`'s, typecheck, lint; `npm run test:e2e` at most twice, only when no other full suite runs (`pgrep -af "maxWorkers=3"`). No container is started or changed.
**Commands:** short plain ones, one step each; read with your read tool, not `sed` or `awk`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. One test run at a time, no load. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p12-opus-r1/` at the ROOT of your folder; leave it there until I write that my copy is made (jest caches in `cache/`, copies of source in `copies/`; your own probes and scripts directly in the folder). No tracked file is changed; no fetch, install, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details in result files.
**Result files** as `data/reviews/t041-s7-p10b-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction. Rate a finding as if the switches were on.
Do not stop for a read-back: start, and finish with a verdict for each part, the status of the old points, new findings in one line each, your answers to 1 to 5, what you did not verify.
