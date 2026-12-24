# Review: T-041 S7 P2b and P2c (the app joins a practice call), fresh Opus, round 1

Yaarian is a friends-first calling app. Friends' calls work already (switched off until the phone test). These slices teach the same call controller to join a practice call between two people who are not friends. Every switch is off, nobody can reach it. **The greatest risk is that something changes in friends' calls.** You wrote none of it.

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian": consent, calls, privacy), `docs/threat-model.md`; in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s7-screens-design.md` sections 0 point 2, 3 whole, 4 (rows about the call), 6.1 rows P2b, **10** ("Joining", points 1 to 6); `t041-s6-design.md` section 3; the brief `s7-p2b-brief.md`; the texts `pr-t041-s7-p2b-body.md` and `-p2c-body.md` (read together: P2c changes one statement of P2b; claims to be checked); `data/reviews/t041-s7-p1-opus-r1.json`, `-p2a-`; D-112, D-302, D-444, D-478 in `ship/decisions.md`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus`: `git switch --detach a6dbe3f0`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P2b `joinPractice`, token | 788df73f..8ebbd614 | F-T-041-2271 to 2282 | `data/t041-s7-p2b-opus-r1.json` |
| P2c one word, end times, name, 20 s | 8ebbd614..a6dbe3f0 | F-T-041-2283 to 2295 | `data/t041-s7-p2c-opus-r1.json` |

In the first file also the status of 2101, 2102, 2111, 2113.

**Look hardest at**
1. **Friends' calls are the same as before:** ringing, accepting, declining, joining, the end screens, "End", block, sign-out, a second call. Is any friend-call test changed or weakened? Compare the paths in `CallController.ts` line by line.
2. **Exactly one word after `true`:** `connected` or `over`, for every way a join can go, also two things at the same moment (the limit and the connection; the server's end and the connection; block and "End call"; sign-out). Never none, never two, never after `false`.
3. **Who sends "End", and how often:** once where a call was accepted and never joined by this phone; none where the server has ended it; never for a call or a ring of somebody else.
4. **The microphone and the room:** after `over`, after the limit, after a block: is the sound stopped, the room left, the token thrown away, in every order? A room that connects late must not leave a microphone open.
5. **The identity:** only the call of this request with these two people; a call read as ended makes no slot; what does the app do with a read that shows another call?
6. **Privacy:** no profile or friends read at any end; no name, id or token in a log; the name goes at "Close" and at sign-out.
7. **A room lost right after connecting counts as never connected** (the builder's own doubt): right?
8. **Do the tests hold what the texts promise?** Faults of your own, own jest cache folder for each.

**Checks:** the tests of `calls/**` and the slices, typecheck, lint. No full app run (clean at this head).
**Commands:** short plain ones; read with your read tool, not `sed`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p2b-opus-r1/` at the root of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s7-p1-opus-r1.json` (`decision` null). A BLOCKER or MAJOR needs a saved reproduction.
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers to 1 to 8, what you did not verify.
