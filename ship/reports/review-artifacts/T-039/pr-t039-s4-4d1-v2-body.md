## T-039 S4.4d1 v2: a simpler verdict (D-443)

Branch `agent/T-039-s4-4d1-v2` from `44544cf3`. (a) readers `4034700a`, (b) spans, facts, join, rules 0 to 3 `dcfab9fe`, (c) rules 4 to 7 `1378fb54`, two more rows `542dde32`, the old verdict's four files removed (D-446) and rows for its last cases `8db3a56e`, the one repair of the hint (D-450): cases `1f53198c`, fix `636be6dd`.

### What the program says is a hint (D-450)
Two reviewers judge each measured run with the recorded numbers. Every sentence begins with "Hint:", and the result carries the note once.

- "Nobody tapped End" only if both phones' records are whole up to the end (1401).
- What may lie inside the talking counts against PASS; only what certainly lies inside counts for a FAIL (1402). Two looks are measured from the start of one dump to the end of the next, and the limit of rule 5 is 4 s: two dumps of 1.5 s and 1 s between them (1404).
- A reading proves a moment only if it is at most 12 s from it, with no unknown value on the way (1403). The reading after `ended` only judges a tap in the last 5 s (1407). The earlier End tap ends the talking (1408).
- "lost" on the phone that did not tap, certainly within 5 s after the tap, is an ordinary end, and the sentence says so; perhaps within it, UNKNOWN (1406).

**Known weak points of the hint, not repaired:** 1405 (a proven fault can disappear when the end of that call was not recorded), 1409 ("neither phone was surely connected for 300 s" can be false when one phone's time was not judged; rule 4 does not look at the first 3 s after "connected", which its sentence does not say), 1410 (many deliberate faults stay green in the tests), 1411 (the list of what part 2 must supply has gaps, and its one number is too generous).
- 1562: "lost" just after End is called ordinary even if that phone's connection was already dead before the tap; with "lost", check that its bytes and energy still grew in its last two readings before the tap.
- 1563: with the End tap's record missing, "lost" on the other phone is FAIL "the connection was lost".
- 1564: what happens in the last 2 to 3 s before End may go unseen (the normal release is excused, and a falling byte count there is dropped).

**How long may a dump be:** dumps up to 2 s with 0.5 s between them passed in 98 % of healthy runs before the repair and now in 38 %, because two looks are measured honestly. Part 2 needs dumps of at most 1.5 s and pauses of at most 1 s. A closing reading after `ended` without energy now judges nothing (1561).

**How wide may the times be**, 300 healthy runs each, dumps 0.4 to 1.5 s with 0.5 s between them, lines known to plus or minus: 0.2 s all PASS, 0.5 s 298, 0.75 s 284, 1 s 236, 1.5 s 11. Up to 0.75 s this is the same as before the repair; from 1 s rule 4 now adds UNKNOWNs. The runs that are not PASS at 0.75 s are "no clear sign within 5 s that the microphone was released" (rules 5 and 6).

### The design
- A moment on the computer's clock is a span. A fact is PASS only if it holds for every moment inside, FAIL only if it is broken for every one.
- A rule is a fixed list of facts for both phones, joined once: FAIL, then UNKNOWN, then PASS. A missing phone, call or dump gives UNKNOWN.
- The sentences of rules 4, 5 and 7 say in how many dumps and how far apart: the audio is sampled.
- **The proof with one phone and the tone peer is no longer judged here; it is by ear.**

### What part 2 must supply
Per line a span `{from, to}` on the computer's clock that contains the true time; per dump its start and end; per phone its two call numbers; the server's three answers. Rule 7 needs line spans narrower than about 5 s, or it stays UNKNOWN.

### The old points
| Point | Where |
|---|---|
| 1281, 1282, 1283, 1284, 1285, 1286, 1287, 1289, 1290, 1292 | row |
| 1288 (tone peer levels) | not taken over, because the tone peer is out |
| 1120 (sentences), 1291 (breakages) | text only; a sentence test, and 30 breakages |
| 1301, 1302, 1303, 1314, 1316, 1244 | test in `phone-reading.test.ts` |
| 1304, 1305, 1306, 1307, 1308, 1309, 1310, 1311, 1312, 1313, 1315 | row |

### Cases of the two old test files
They are rows of `phone-rows.test.ts`, except: the tone peer cases (out); "one reading twice counts once" (readings are counted by the phone's time, and a line read twice is one line in the reader); "a late line counts against us" (now spans, row 1308); "damaged at random" (now the properties).

Changed expectations:
| Case | Before | Now | Why |
|---|---|---|---|
| a number or time that goes back | restart | not known | only a new n = 1 is a restart |
| 298.5 s on both phones | PASS | UNKNOWN | the longest needs 300 s |
| End released after 5 s | 4.5 s limit | 5 s limit, row uses 5.5 s | plain 5 s |
| no sound yet at the first tap | FAIL | UNKNOWN | a tap is judged by the next reading, a bad one spoils nothing |

The dump fixtures in `phone-reading.test.ts` now carry both mode lines, as Android 12 to 16 print them.

### Beside the plan
- "Sound data arrived, but silence" is FAIL when the energy does not change from the first reading of the call to its end while bytes arrive.
- Rule 2 counts readings at least 1 s apart, so that one late timer loses none.

### Checks
All script tests of the phone command and the verdict (192), jest `__tests__/phone` (20), the table among them with three properties: 300 healthy runs with timers 300 ms late, dumps of 0.4 to 1.5 s and 200 ms clock error are all PASS; wider spans, and values that are not known, never turn a rule into PASS or FAIL over the table. 30 breakages all turned the table red before the repair; they were not run again. `npm run typecheck`, `npm run lint`, `eslint scripts/phone-*.ts`, `bash scripts/check.sh`: pass. The type check of the scripts passes apart from one untracked file in the worktree that is not part of the branch.

### Not covered
- The earlier separate model of the rules was not adapted and run.
- No real phone has answered any of this.
- Size: the verdict is 498 lines in three files (`phone-fact.ts`, `phone-rules-call.ts`, `phone-verdict.ts`), more than the 348 before, not less as planned. (b) added 450 lines; (c) added 221 and removed 298.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
