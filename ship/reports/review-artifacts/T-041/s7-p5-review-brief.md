# Review: T-041 S7 P5a1, P5b1, P5b2 (the state machine of the person who is asked), fresh Opus, round 1

Yaarian is a friends-first calling app. One person asks another for a practice call; the other sees a card with "Yes, start the call" and "Not now". These slices are the thinking part of that second person's app: one pure function, no timer, no network, no screen. Nothing uses it yet. You wrote none of it.

**Read:** `docs/review-protocol.md`, `PROJECT.md` ("yaarian"); in the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only) under `ship/reports/review-artifacts/T-041/`: `t041-s7-screens-design.md` sections 1.2, 1.3, **2.2 whole**, 2.3, 3 ("Meeting"), 4, 6.1 rows P5, **10** ("The asked person's machine"); `t041-s6-design.md` sections 3 and 5; the brief `s7-p5-brief.md`; the texts `pr-t041-s7-p5a1-body.md`, `-p5b-body.md` (P5b1), `-p5b2-body.md` (claims to be checked); D-302, D-444, D-478 in `ship/decisions.md`. The server's real answers to a yes: `git show 01622cff:projects/yaarian/services/backend/src/talk/accept.ts` (a next slice adds a limit of 3 s: 503, nothing stored).

**Your folder:** `/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-astra`: `git switch --detach 974afbcd`, `npm run build:shared` in `projects/yaarian`. What lies in `projects/yaarian/data/` and `node_modules/.vitest-cache` belongs to others: leave it.

| Slice | Diff | Finding ids | Result file |
|---|---|---|---|
| P5a1 cards | 788df73f..66abfd63 | F-T-041-2201 to 2210 | `data/t041-s7-p5a1-opus-r1.json` |
| P5b1 yes | 66abfd63..ef5782cb | F-T-041-2211 to 2220 | `data/t041-s7-p5b1-opus-r1.json` |
| P5b2 cancel, block, clean-up | ef5782cb..974afbcd | F-T-041-2221 to 2235 | `data/t041-s7-p5b2-opus-r1.json` |

**Known and not a finding:** rule 2 (reading the card again after its length is over; a hidden card is read before it is shown) and the three tries of "Not now" come in a slice of their own (P5a2). Everything else counts.

**Look hardest at**
1. **A yes is given only by a finger on this card:** never for another request than the one drawn, never twice, never by a repeat after "Cancel" or a block; the same session joins once.
2. **Stuck states.** Drive the machine with random sequences of your own (network down and up, 503, late and unreadable replies, 409 with a failing read, events before and after, second phone, slot busy, block): it always reaches an end by itself; never two joins, never two "End", never a phase without a timer or an answer under way; the asker is never left waiting longer than the rules say.
3. **"End" only for a call that this session accepted and never joined.** The builder changed two expectations of P5b1 in P5b2 on purpose: right?
4. **What the screen would say:** nothing about the asker's state; one text for cancelled, run out and answered elsewhere; no text after a block; every text stays until "Close".
5. **The table of rule 3** and the ten decisions in section 10, one by one, against the server's real answers.
6. **What P6 must keep** (abort at the limit, `callSlot` once more after `joinPractice` was refused): is the list in the texts complete?
7. **Do the tests hold what the texts promise?** Faults of your own, own jest cache folder for each.

**Checks:** the machine's tests, typecheck, lint. No full app run (clean at this head).
**Commands:** short plain ones; read with your read tool, not `sed`; tools only from `node_modules/.bin`, never `npx`; no heredoc, no variable in a redirect, no `rm`/`mv`, no `git show … >`. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/t041-s7-p5-opus-r1/` at the root of your folder; leave it there, I copy it first (jest caches in a subfolder `cache/`). No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
**Result files** as `data/reviews/t041-s6b2-opus-r1.json` (`summary`, `findings`; status open; `decision` null). A BLOCKER or MAJOR needs a saved reproduction. Nothing uses the machine yet: rate a finding as if it were in use.
Do not stop for a read-back: start, and finish with a verdict for each slice, one line for each finding, your answers to 1 to 7, what you did not verify.
