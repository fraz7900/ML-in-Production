# Review of the staff command with K3p (T-053 and T-055, CRITICAL): fresh Astra = S, fresh Opus = O

You wrote none of it. `k3o-review-brief.md` and `k3n-review-brief.md` beside this file hold in full (and the older briefs they name): what the command does, rubric, rules, result format. This page says only what is different. The exact head stands in your start message; branch `agent/T-053-k3p-notice-page`. Goal: `k3p-brief.md`. The builder's report, claims: `k3p-build/`.

- **S:** Astra reviewed `ad5d066c6e5ae9a8a99b914309f7c7745e78e4fe`: T-053 FAIL (840, MAJOR), T-055 PASS (`k3o-s/`). Your delta is `ad5d066c..<head>` only: seven product lines in `menu.ts`, one new test file, one assertion in `k3o-once.test.ts`. Very small: keep it very small.
- **O:** Opus last read `27db3829ac580eaf7a052962ecf2da227924b48d`. Your delta is `27db3829..<head>`: points 1 to 7 of `k3n-review-brief.md`, points 1 to 6 of `k3o-review-brief.md`, and this page.

**Do**
1. 840 by the saved probes in `k3o-s/`, unchanged, in the real terminal too: on each of the three confirmation pages every sentence of a kept notice stands exactly once, whether or not the screen was cleared on the way.
2. **The clear before the page.** `askConfirmedWord` now clears the screen when there is a notice. Does that take away anything the reader still needs to decide rightly and that the page does not repeat (what the account is, a warning, the answer to an earlier question)?
3. **Taking the notice in `lostPhone`.** After an account was shown the notice is forgotten. On every way out from there (own account, suspended, banned, closed with newer, a window too narrow before or after typing, a lookup that ends in an error, "go back"): is a decision that was made never lost before the reader could see it once, and never said twice?
4. 790, 780, 781, 785, 793 stay as they were.
5. 841: does test 792 now fail when the warning is swallowed?
6. Two faults of your own (O: four), file cache off, each proven loaded.

Measure any doubt against the start commit of your delta: what was already so there is pre-existing.

**Known, not to be reported again:** the lists of the older briefs.
**New ids:** S `F-T-053-845` to `849`, `F-T-055-463` to `465`, scratch `data/k3p-s/`, database `yaarian_k3ps_test`. O `F-T-053-820` to `829`, `F-T-055-445` to `449`, scratch `data/k3p-o/`, database `yaarian_k3po_test`. Results `t053.json` and `t055.json` there, each with a `verdict` at the exact head; `decision` stays null.
The orchestrator runs all of `src/staff` and the lock scan, typecheck and lint: do not repeat them.
