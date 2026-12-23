# T-039 S4.4d1 v2: first review of the new verdict of the phone test

Later two real phones call each other for five minutes; each phone writes lines, the computer reads them and Android's own description of the sound, and this code says for eight rules (0 to 7) PASS, FAIL or UNKNOWN. A wrong PASS lets us believe that people hear each other; a wrong FAIL or UNKNOWN costs a person a whole run. Weigh both. The first version had many faults with two common roots, so it was built anew: **every time is a span (from, to), every rule is a list of facts, the facts are joined in one place.** Nothing waits for this review: the first try of the user is by ear.

- **Object:** head `8db3a56e` (`agent/T-039-s4-4d1-v2`), base `44544cf3`; read the program as it is: `projects/yaarian/scripts/phone-*.ts` of the verdict and the two readers (`phone-line.ts`, `phone-audio-dump.ts`) with their tests; about 430 lines of verdict. Pure functions: no phone, server or database.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-4d1-v2-brief.md` (roots and my rulings), `s4-4d1-v2-plan.md` (the accepted table of facts), `pr-t039-s4-4d1-v2-body.md` (what was done, every old point, every changed expectation), `t039-s4-line-format.md`, `t039-s4-harness.md` section 4; D-439, D-440, D-443, D-444, D-446. The old findings: `data/reviews/s4-4d1-opus-r2.json`, `s4-4d1-astra-r1.json`, their tests in `s4-4d1-opus-r2/` and `s4-4d1-astra-r1/`.

## Judge
1. **Is each old point closed** (F-T-039-1120, 1281 to 1292, 1301 to 1316)? Use the old reviewers' cases, adapted to the new input.
2. **Write your own model of the rules from the plan before you read the code,** or adapt Opus's `model.ts` of the last round (the author did not run it). Random runs, damaged in all ways that you can think of: every PASS of the code where the model says no, and every healthy run that is not PASS.
3. **Spans:** is an edge ever taken for the time itself? Less certainty must never turn a non-PASS into PASS, nor UNKNOWN into FAIL. And is it still useful: a healthy run with real jitter (timers 300 ms late, dumps 0.4 to 1.5 s long, clock error 200 ms, lines that arrive in bundles) must be PASS. How wide may the spans be before nothing is PASS any more? A number for each rule helps part 2.
4. **The author's own choices:** 0.5 s of slack in the 15-second window for PASS only; readings count from 1 s apart; "sound data arrived, but silence"; the tone peer left out; "in N readings, at most X s apart" for what can only be sampled.
5. **The sentences:** true, and does the person learn the right next step?
6. **What must part 2 supply** (reading logcat and dumpsys)? Check the text's list for gaps.
7. Is anything more complicated than it needs to be? A rule less is better than a rule that lies.

If you find a MAJOR of one of the two old roots, say so in the first line: I then ask the user whether the automatic verdict is worth it at all (D-443).

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a broken rule or documented behaviour AND a saved reproduction. First in every evidence text: `[missing context]` or `[ordinary mistake]`. IDs from the range in your prompt. For "status" use only: open, fixed, not-fixed, regressed; "decision" stays null.
- Change no file in place; your own tests and copies only in `data/<name>` at the root of your folder, nothing in `/tmp`. At most 2 workers, about a minute per run, no full suite. No commit, push, fetch or install. `zz-debug.test.ts`, if you see it, is a known leftover.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no program name in a variable, no `rm` or `mv`. A blocked command ends that step and is reported with its code; nobody uses `dcg allow-once`. Nobody pushes to `main`, force-pushes or deletes it.
- Leave the files of others in `data/` alone and unread, and your own scratch until the orchestrator has copied it.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, findings by ID, what you ran, what you did not verify.
