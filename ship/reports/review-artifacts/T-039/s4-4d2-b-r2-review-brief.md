# T-039 S4.4d2, part b after its fix pass: play one of the two readers

Two real Android phones call each other for five minutes; the computer records it. **An Opus and an Astra reader then judge the run from the record, with a table and one page of rules (D-450).** The table and the page are what you review. The first review played a reader with 14 records and could not tell 7 bad ones from a good run: FAIL (F-T-039-1661 to 1674). One fix pass followed.

- **Object: `92ee6dab..cc63796a`** (branch `agent/T-039-s4-4d2-table`): the table (`phone-show.ts`), the live lines (`phone-record-live.ts`), the page `docs/phone-run-rules.md`. The recorder below it (up to `92ee6dab`) is reviewed by others at the same time; a fault that you meet there is "out-of-diff", but name it.
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only): `ship/reports/review-artifacts/T-039/s4-4d2-b-fix1-brief.md` (what was asked), `s4-4d2-brief.md`, `pr-t039-s4-4d2-b1-body.md`, `-b2-body.md` beside it; `data/reviews/s4-4d2-b-opus-r1.json`; its records in `s4-4d2-b-opus-r1/`; D-435, D-439, D-450 in `ship/decisions.md`.
- **Ruling on 1666 (replaces the sentence in the fix brief):** each phone at least 298 s, one at least 300 s, from its "connected" to the first End tap. The hint already measured so and is unchanged. Page, table and hint must say the same.

- **Decision of the user (D-457, settled):** a run in which a phone's clock is set or the computer sleeps does not count and is repeated. The table then shows only `!! DOES NOT COUNT` with the reason; the page says so. Read also `s4-4d2-fix3-brief.md` part B and `pr-t039-s4-4d2-table-body.md`. The page names two blind spots; both are accepted.

## Judge
1. **Play the reader.** Make at least twelve records of your own (not the fourteen in the repository) with the program's own test world: some good, most with ONE broken or unseen rule, some with a fault near the end or only in the call with Block. Judge each only from the table and the page, write your verdict down, then compare with what you built in. **A bad or unknown record that a careful reader would pass is a MAJOR.** Also the other way: a good run that a reader would have to call bad.
2. **1661 to 1674: fixed?** Each again with its status.
3. **The sentence at the top of the page:** has whatever a rule forbids, or was not seen, really a line with `!!`? Search for a forbidden thing without one. Would an honest run on real phones be full of `!!` (one person silent for 20 seconds, a cable that wobbles once, Android 10 or 11), so that nobody looks at them any more?
4. **The new exception:** a "lost" within 5 s after the other phone's tap, with bytes still rising until then, prints no `!!`. Can a connection that really died hide behind it?
5. **Nothing private** in table, live lines or error texts.
6. Do the tests notice it when a mark or an age is taken out (two or three deliberate faults in a copy)?

## Rules
- Severity and classes as in `docs/review-protocol.md`; BLOCKER and MAJOR need a named rule or a broken criterion AND a saved reproduction (the record itself). First in every evidence text: `[missing context]` or `[ordinary mistake]`. "status": open, fixed, not-fixed, regressed; "decision" stays null.
- Change no file in place; your own files only in `data/<name>` at the root of your folder, nothing in `/tmp`; the files of others in `data/` stay unread. One worker, single files; `--fsModuleCache=false` for a deliberate fault. Your scratch stays until the orchestrator has copied it.
- **The user may be testing with two phones on this computer** (folder `t-039-201-review-opus`): never touch that folder, its processes, lock files, ports (3000, 8081, 17880, 17881) or the adb server. No phone, no real `adb`, Docker, LiveKit or Metro.
- Commands: files with your write tool and full paths; short plain commands; no heredoc, no variable in a redirect, no `rm` or `mv`. A blocked command is reported with its code; nobody uses `dcg allow-once`. No commit, push, fetch or install. Nobody pushes to `main`, force-pushes or deletes it.
- Result as JSON: `{"summary","findings":[{"id","severity","class","status","file","line","title","evidence","test","decision": null}]}`. Finish with a short message: verdict, your list of records with "built in / judged", findings by ID, what you did not verify.
