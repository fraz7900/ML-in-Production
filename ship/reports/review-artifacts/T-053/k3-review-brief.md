# Review: the staff command, whole (T-053 K3a3, K3a4, K3b1, K3b2, K2f, K3b3; CRITICAL care), fresh Opus

Yaarian is a friends-first calling app. One person reads reports in a terminal and can keep a report, close it, suspend, ban and lift. The functions below it were reviewed (K1, K2 to K2e); K3a passed, K3a2 failed on two untrue statements, K2 failed at Astra on two mistakes (F-T-053-401, 402). These six slices repair that and build the command. You wrote none of it. **This person decides about people by what the screen says, so a sentence that is untrue is a serious mistake.**

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `docs/review-protocol.md`, `docs/threat-model.md`; in `ship/decisions.md` D-491, D-494, D-498, D-503, D-504, D-509, D-515, D-521, D-523; the briefs `ship/reports/review-artifacts/T-053/k3-brief.md`, `k3a3-brief.md`, `k2f-brief.md`; the results `data/reviews/t053-k3a-opus-r1.json`, `t053-k3a2-opus-r1.json` (FAIL), `t053-k2-astra-r1.json` (FAIL); probes `T-053/k3a-opus-r1/` and `T-053/astra-a4/`; the builder's texts `T-053/pr-t053-k3a3-body.md`, `-k3a4-body.md`, `-k3b-body.md`, `-k2f-body.md` (claims to be checked).
**Your folder** is in my message: `git switch --detach 3471d419`, `npm run build:shared` in `projects/yaarian`. Own test database `YAARIAN_TEST_DATABASE=yaarian_k3opus_test` (you drop it by its full name).

| Slice | Diff | Points | New ids | Result file |
|---|---|---|---|---|
| K3a3 | 3e2a2b42..6b9ad9cc | F-T-053-326, 328, 336 (MAJOR), 337 (MAJOR), 338 to 340, 342 | F-T-053-442 to 450 | `data/t053-k3a3-opus-r2.json` |
| K3a4 | 6b9ad9cc..0e4f5155 | F-T-053-321 to 325, 327, 341 | F-T-053-451 to 460 | `data/t053-k3a4-opus-r1.json` |
| K3b1 | 0e4f5155..0283bfdd (with bdffb3e1) | the command, reading only | F-T-053-461 to 475 | `data/t053-k3b1-opus-r1.json` |
| K3b2 | 0283bfdd..34376f07 | keep, suspend, ban, lift | F-T-053-476 to 490 | `data/t053-k3b2-opus-r1.json` |
| K2f | 34376f07..032823a1 | F-T-053-401 (BLOCKER), 402 (MAJOR) | F-T-053-491 to 500 | `data/t053-k2f-opus-r2.json` |
| K3b3 | 032823a1..3471d419 | closing a report, README | F-T-053-501 to 510 | `data/t053-k3b3-opus-r1.json` |

K3b1 (559 lines) and K3b2 (408) are over the target; accepted.

**Look hardest at**
1. **Every sentence on every screen, true?** Random histories (reported, registered anew, suspended, deleted, lifted, banned, two reports about one person, a reporter who is reported, a person with three accounts one after the other): what the screen says against what is stored. One report, the list and "in force now" never contradict each other.
2. **The reader acts on the wrong person, or on something old:** a second reader, a decision that came between the screen and the key, a report closed meanwhile, an account replaced between two screens. What is asked before suspend and ban; what stands there after `done`, `already`, `busy`, `unsure`, `not_stored`, `call_ending`? Can the person be told "done" when it was not?
3. **401, 402:** the old reproductions; a call that rings, that is just accepted, that nobody ends because the server is off; a lift of a deleted account; a suspension whose end passes in the very last moment: how small is what is left?
4. **Reading only:** in K3b1's mode nothing can change anything, whatever is typed; `STAFF_ADULTS_ONLY`; only "until lifted".
5. **The terminal:** text of people that tries to look like the command's own words, colours, cursor moves, very long names, right-to-left; a window of 40 columns; Ctrl-C, end of input, a lost connection in the middle of a decision; what stays in the terminal's history or in a log?
6. **What the reader must not learn:** a block against themselves (D-515); who reported, where it is not needed; their own reports.
7. **The log (D-498):** exactly one line for each act, none for a refused one, never who was reported.
8. The reasons offered (`rules`, `harassment`, `spam`, `review` for what is not urgent): do they fit the words that the suspended person reads in the app?
9. Faults of your own, `--fsModuleCache=false`, each proven loaded.

**Checks:** `src/staff/**`, `safety/**`, close and delete, calls' end, lock scans, typecheck, lint of the changed files. No full run (clean: 2988). One test run at a time, at most 3 workers; others run tests too. Scratch only in `data/t053-k3-opus-r1/` at the ROOT of your folder, without links.
**Commands and the way to finish** as in `T-052/e9c-review-brief.md`: short plain ones, no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, never `npx`; long runs as background commands whose log you read when they end; a dcg block is reported and not walked around. Leave your scratch until I write that my copy is made. No tracked file is changed; no fetch, install, container, push or pull request. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public.
A BLOCKER or MAJOR needs a saved reproduction. `decision` null; status `open`, `fixed`, `deferred`, `regressed`. Points of another task than the file's go into its summary. No read-back: start, and finish with a verdict for each slice, the status of the old points, new findings in one line each, your answers, what you did not verify.
