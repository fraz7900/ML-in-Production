# Review: T-041 S7 P3a, P3b, P3c (the asker's state machine in the app), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call and waits; the other may say yes, "not now" or nothing. These slices are the thinking part of the asker's app: one pure function, no timer, no network, no screen. Nothing uses it yet. You wrote none of it.

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s7-screens-design.md` sections 1.1, **2.1 whole**, 2.3, 3 ("Meeting"), 4, 6.1 rows P3, **10** (the decisions made while building); `t041-s6-design.md` section 3; the brief `s7-p3-brief.md`; the texts `pr-t041-s7-p3a-body.md`, `-p3b-body.md`, `-p3c-body.md` (claims to be checked); D-302, D-444, D-477, D-478 in `ship/decisions.md`. The server's real answers: `git show 01622cff:projects/yaarian/services/backend/src/talk/<file>`.

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-s4-design`: `git switch --detach 3a3ff4c1`, `npm run build:shared` in `projects/yaarian`.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P3a sending | 24c032f8..b6418822 | F-T-041-2141 to 2150 | `data/t041-s7-p3a-opus-r1.json` |
| P3b waiting, the yes | b6418822..5bc444f9 | F-T-041-2151 to 2160 | `data/t041-s7-p3b-opus-r1.json` |
| P3c leaving, conflicts | 5bc444f9..3a3ff4c1 | F-T-041-2161 to 2175 | `data/t041-s7-p3c-opus-r1.json` |

**Look hardest at**
1. **Stuck states.** From every phase, with every input that can still come (or never comes): does the machine always reach an end by itself? Drive it with random sequences of your own (network down and up, 503, late replies, both events lost, two taps, phone clock jumping): never two joins, never two "End", never a phase without a timer or an answer under way, never more than 6 creates a minute.
2. **A yes is not lost and not forced on anybody:** after leaving, exactly one "End" and only for a request that this run sent; a request of the other phone is never joined, ended or cancelled (limit of plan section 10, point 3, is accepted).
3. **What the screen would say:** never "not sent" for a request that may exist, never the waiting sentence before 201 or 200, one text for every ending, nothing that tells shown from held.
4. **The key:** same key for repeats; a new one only when no request can be open.
5. **What P4 must keep** (timers, `callSlot` = other calls only, effects): is the list in the texts complete, and can a runtime follow it without knowing the inside?
6. **Do the tests hold what the texts promise?** Faults of your own, own jest cache folder for each.

**Checks:** the machine's tests, typecheck, lint. No full app run (one red at 3a3ff4c1: `phoneCallTest.test.ts`, "kills child group…", known, T-039, passes alone).
**Commands:** short plain ones; read with your read tool, not `sed`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p3-opus-r1/` at the root of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s6b2-opus-r1.json` (`summary`, `findings`; status open; `decision` null). A BLOCKER or MAJOR needs a saved reproduction. Nothing uses the machine yet: rate a finding as if it were in use.
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers to 1 to 6, what you did not verify.
