# Review of the erasing job with F6f (T-052 E6, CRITICAL): fresh Astra = S, fresh Opus = O. A SMALL review

You wrote none of it. The exact head stands in your start message; branch `agent/T-052-f6f-clean-checkout`. Delta: `10feaa11241e65f13742db62d14a9427874803a7..<head>`: tests and one README line, no product code.
Read: `f6f-brief.md` (what must be true), `f6e-o/t052.json` (Opus on the whole job at 10feaa11: FAIL, only because of 730), `f6e-o/hear-result.md`, `f6e-s/` (Astra at 10feaa11: PASS). Rules and result format: `f6bc-review-brief.md` beside this file. The builder's report (`f6f-build/`) is a claim.

1. **730.** On a clean copy without `services/backend/dist` and without old caches, in the order CI uses (`.github/workflows/yaarian.yml`, `test:m1`): do the tests of `src/safety/erase` pass, and does nothing else in the server's tests need a build that nothing makes? Search for every use of `dist` in test files, also in `src/staff` and `scripts/`.
2. **What was lost?** Compare each changed test with its old text: is any assertion weaker, gone, or now true for another reason (for example a start with `tsx` that fails early with end code 1)? Is the symlink case still a real one?
3. **The built command.** Does the new assertion in `build.test.ts` really start the file that was just built, also when an older `dist` lies there? What fault in the built command would nobody notice now? Say whether that matters.
4. **731.** Is the new test red when a failing list is no longer said, and green for no other reason (hits exactly the list query, not another one)?
5. **732.** Is every word of the README line true against `loop.ts` and `hear-result.md`?
6. Two or three own faults, not the builder's: file cache off, each proven loaded by a mark.
7. The diff changes nothing outside the files named in `f6f-brief.md`.

**Known, not to be reported again:** MINOR 810 to 815, 536/539/550; the silence of up to 12 hours before `erase_late` when the list uses up its 10 seconds (documented); erasing is off until F7.
**New ids:** S `F-T-052-816` to `819`, scratch `data/f6f-s/`, database `yaarian_f6fs_test`. O `F-T-052-733` to `739`, scratch `data/f6f-o/`, database `yaarian_f6fo_test`. Result `t052.json` in your scratch, with a `verdict` for the exact head. Base for the record: `1155aa46e205ff3db74ffcea33e21226bc8bf068`: because the older rounds covered `1155aa46..10feaa11`, your verdict says whether the whole now passes.
The orchestrator runs the whole server suite on a clean copy, typecheck and lint: do not repeat them.
