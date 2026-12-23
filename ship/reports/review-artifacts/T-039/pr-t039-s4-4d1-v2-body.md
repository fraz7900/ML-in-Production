## T-039 S4.4d1 v2: a simpler verdict (D-443)

Branch `agent/T-039-s4-4d1-v2` from `44544cf3`. (a) readers `4034700a`, (b) spans, facts, join, rules 0 to 3 `dcfab9fe`, (c) rules 4 to 7 `1378fb54`, two more rows `542dde32`.

**Not ready to push:** the four files of the old verdict (`phone-verdict-call.ts`, `phone-verdict-world.ts`, `phone-verdict.test.ts`, `phone-verdict-fix.test.ts`) are still there, because removing them needs the user. They expect the old verdict, so the scripts type check fails in them and jest fails exactly on the two old test files. Everything else passes. When they go, their two names also leave the list in `phoneCallTest.test.ts`.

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
102 tests in the table and the reader file, among them three properties: 300 healthy runs with timers 300 ms late, dumps of 0.4 to 1.5 s and 200 ms clock error are all PASS; wider spans, and values that are not known, never turn a rule into PASS or FAIL over the table. 30 breakages all turn the table red. `npm run typecheck`, `npm run lint`, eslint on the new files, `bash scripts/check.sh`: pass.

### Not covered
- A wrong dump that only straddles the start or the end of the talking is not counted in rule 4.
- The earlier separate model of the rules was not adapted and run.
- No real phone has answered any of this.
- Size: the verdict is 432 lines in three files (`phone-fact.ts`, `phone-rules-call.ts`, `phone-verdict.ts`), more than the 348 before, not less as planned. (b) added 450 lines; (c) added 221 and removed 298.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
