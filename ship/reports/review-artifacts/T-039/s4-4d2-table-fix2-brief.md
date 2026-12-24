# T-039 S4.4d2, the table: one source for the marks (last narrow pass, D-459)

A fresh Opus played the reader with 24 records of its own (`data/reviews/s4-4d2-table-opus-r2.json`, records and scripts in `ship/reports/review-artifacts/T-039/s4-4d2-table-opus-r2/`, main checkout, read only): 13 of 14 old points are fixed, but 16 of 19 bad or unknown records have no `!!` line. FAIL: 4 MAJOR (F-T-039-1821 to 1824), 5 MINOR (1825 to 1829), 1674 only in part.

Branch: `agent/T-039-s4-4d2-table`, new commits on top of `cc63796a`.

## The reason and the simple idea
The table finds bad things with its own second logic, and forgets some. The hint (`phone-verdict.ts`, `phone-rules-*.ts`) already judges every rule for each phone with three values, and it said "unknown" or "fail" for most of the records that the table left unmarked. So do not add more searches to the table: **the marks come from the hint's rules.**
1. **For each rule and phone (and call) for which the hint does not say PASS, the table has a line that begins with `!!`, with the rule's name and the hint's reason in words.** These lines stand together at the top, under the first line, in the order of the page. The numbers below stay for judging and need no marks of their own; a mark that only repeats the hint goes away. What the table marks today and the hint does not know (lost lines, faults of the readers of the log, port mappings, "nobody looked") stays.
2. **The property that a test holds for ALL records in the set:** no `!!` line if and only if every rule of the hint is PASS for every phone and nothing of the kind named at the end of 1 happened. The reviewer's records C to L, O, Q, S, U to X come into the set (made by the program's test world, small).
3. Then the hint must be right where it was too kind:
   - **1824, 1829:** an end that lies before the tap for certain fails rule 5 or 6; an end whose span crosses the tap is unknown. The table never writes "kept" for a negative time, but "ended 1.9 s BEFORE the tap".
   - **1823:** "lost" just after the tap is ordinary only if the last reading is at most 7 s old at the tap; otherwise unknown, with that age. The page says: a connection that died in the last 7 s before the tap cannot be seen.
   - **1829, 1826 a:** a third connected call, or one that ended "lost" in between, fails rule 0. **1826 b to e:** a call that the server does not know, End tapped on both phones, "connected" twice, "stopped" inside a call: unknown with that reason; the table names the phone that tapped FIRST.
   - **1825:** another sound mode after the tap is unknown for rule 5 or 6.
4. **1822:** a time without growth is measured as the hint measures it (from the known reading before the rise to the next one); the last rise is given as "between a and b s before the end".
5. **1821:** beside each "I hear" tap stands the sound energy of the first reading at or after it.
6. **1827:** only lines of a call without a time are marked. **1828:** the warning comes 20 s after "blocked". **1826 f:** the page says "a good run has none, except on Android 10 and 11".
7. **1674:** for each kind of mark one record in the set that goes red without it; the property of point 2 covers most.

The page `docs/phone-run-rules.md` stays about one page.

## Limits
About 260 added lines with tests, and `phone-show.ts` does not get longer; past 330 added tell me at that moment. The recorder (`phone-record*.ts`) is under review: do not touch it. Rules, commands, scratch (in `data/<name>` at the ROOT of your folder), checks and the user's phone test as in `s4-4d2-fix3-brief.md`: files with the write or edit tool, no heredoc, no `rm`. Push when done (ordinary push). Text `data/pr-t039-s4-4d2-table-body.md` brought up to date.
Finish with: head, lines, each finding with its test, the list of records with "marks / hint", results.
