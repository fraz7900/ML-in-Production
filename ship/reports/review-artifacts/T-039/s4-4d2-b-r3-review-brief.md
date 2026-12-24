# T-039 S4.4d2, table for the two readers: last look (D-459)

Two real Android phones call each other for five minutes; the computer records it. **An Opus and an Astra reader then judge the run from the record, with a table and one page of rules (D-450).** The round before played the reader with 24 records; most bad ones had no `!!` line: FAIL. Now the marks come from the program's hint, which judges every rule for every phone.

- **Object 1 (the main one): the table `cc63796a..aace10a4`** (branch `agent/T-039-s4-4d2-table`): `phone-show.ts`, the hint (`phone-verdict.ts`, `phone-rules-*.ts`), the page `docs/phone-run-rules.md`. If you are the Astra reader, your object is the whole table `92ee6dab..aace10a4`.
- **Object 2 (small): four repairs of the recorder `92ee6dab..c491a377`** (43 lines; contained in your head by a merge with two small conflicts: were they solved rightly?). F-T-039-1841 to 1844.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `s4-4d2-table-fix2-brief.md` (what was asked), `pr-t039-s4-4d2-table-body.md`, `s4-4d2-b-r2-review-brief.md` (the round before: ALL ITS RULES hold for you, and its section "Judge"; only object and IDs differ); `data/reviews/s4-4d2-table-opus-r2.json` with the 24 records in `s4-4d2-table-opus-r2/`, `data/reviews/s4-4d2-simple-opus-r1.json`; D-435, D-439, D-450, D-457, D-459.

## Judge
1. **Play the reader,** with at least twelve NEW records of your own from the program's test world, each with one broken or unseen thing that nobody has tried yet (go through the page rule by rule and ask: what else could go wrong in a real call?), and two or three good ones. Judge only from table and page; then compare. **A bad or unknown record that a careful reader would pass is a MAJOR;** so is an ordinary good run that a reader must call bad.
2. Now that the marks hang on the hint: **where is the hint itself too kind?** That is the one place where a fault can hide in both. And where is it so strict that a real, good run would never be without `!!` (delays of a real cable and of `dumpsys`, one person silent, End tapped a little late)?
3. 1821 to 1829, 1674, 1841 to 1844: each with its status.
4. The page: about one page, true, the same limits as table and hint; is it clear that `!!` lines come from the program and that the reader still judges?
5. The property test ("marked rules are exactly those that the hint does not pass"): does it really hold for every record, and does it notice a mark that is taken out?

New findings with the IDs from your prompt. Finish with a short message: verdict, your list of records with "built in / marks / judged", findings by ID, what you did not verify.
