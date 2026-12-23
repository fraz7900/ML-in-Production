# T-039 S4.4d1: first Astra review of the verdict of the phone test

An ordinary quality review of a small tool: two real phones call each other for five minutes, each phone writes lines, the computer reads them with Android's own description of the sound, and `phone-verdict.ts` says for seven rules PASS, FAIL or UNKNOWN. A wrong PASS lets us believe that people hear each other; a wrong FAIL or UNKNOWN costs a person a whole run. Weigh both.

- **Object:** `b0c9cdb2..44544cf3` (readers `phone-line.ts`, `phone-audio-dump.ts`; verdict `phone-verdict.ts`, `phone-verdict-call.ts`; their tests). Pure functions: no phone, no server, no database is needed.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-039/t039-s4-harness.md` section 4 (the rules), `t039-s4-line-format.md` (the locked line, with D-435 and D-439), `s4-4d1-brief.md` and `s4-4d1-fix1-brief.md` (what was asked, with my rulings), `docs/review-protocol.md`. D-440 in `ship/decisions.md`.

## Already known: do not report these again, and do not spend time on them
1281 Block passes although the microphone was off before the tap. 1282 an "I hear" tap in the first seconds spoils a good run. 1283 one null reading, and the reading after the end. 1284 one pair of call numbers for both phones. 1285 one phone's record given for both. 1286 who ended is not compared with who tapped. 1287 298 s on both phones. 1288 unit and smallest value of the tone peer's levels. 1289 "Call again" soon after End. 1290 `stopped` inside a call. 1291 eight breakages stay green. 1292 energy that stands still later. 1120 the sentence of rule 3. 1244 the reader refuses `c: null` in a tap.
They are repaired in the next pass, together with what you find. Say so if one of the rulings in D-440 would itself lead to a wrong verdict.

## Judge
1. Is there any OTHER way to a PASS for a rule that was not shown? Write your own expectation from the rules before you read the code.
2. Is there any other healthy run that gives FAIL or UNKNOWN? Think of real phones: one phone slower than the other, a short drop, lines that arrive late or in bundles, clocks that differ, the person taps twice, late, or in another order.
3. The two readers: invalid, cut, doubled, reordered lines; dumps of other Android versions (10 to 15), of other apps recording at the same time, cut dumps.
4. Do the sentences tell the person the truth and the right next step?
5. Privacy: nothing of an invalid line or a dump is shown or stored.

## Rules
- Finding IDs F-T-039-1301 to F-T-039-1320. MAJOR needs a reproduction and a broken rule or documented behaviour. For `status` use only: open, fixed, not-fixed, regressed.
- Result: `data/s4-4d1-astra-r1.json` in your folder, `{ "summary": "...", "findings": [ { "id", "severity", "class", "status", "file", "line", "title", "evidence", "test", "decision" } ] }`; the summary begins with PASS or FAIL. `class`: new, regression, pre-existing, out-of-diff.
- Scratch only in `data/s4-4d1-astra-r1/`; tests of your own there. Other files in `data/` belong to others. `projects/yaarian/scripts/zz-debug.test.ts`, if you see it, is a known leftover: leave it.
- Economical: small runs, one worker, no full suite. One plain command per run; no heredoc, no variable in a redirect. A blocked command is reported, never worked around; nobody uses `dcg allow-once`. No commit, push, fetch or install. Nobody pushes to `main`, force-pushes or deletes it.
- Keep your scratch until I say that it has been copied.
