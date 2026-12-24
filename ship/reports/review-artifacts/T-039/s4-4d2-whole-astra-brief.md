# T-039 S4.4d2: recorder and table of a measured phone call, one joint review (Astra)

Two real Android phones call each other for five minutes; the computer records what happens, each thing with its time; an Opus and an Astra reader then judge the run from the record, with a table and one page of rules (D-450). An ordinary quality review of a development tool before its first real use.

- **Object, one result: `5cc53cd3..7fe603b4`** (branch `agent/T-039-s4-4d2-table`), checked out in your folder. It holds
  1. the recorder made simpler (`5cc53cd3..c491a377`): the answer to the findings F-T-039-1601 to 1611 of the last Astra round at `5cc53cd3`;
  2. the table, the hint and the page of rules (`phone-show.ts`, `phone-verdict.ts`, `phone-rules-*.ts`, `phone-record-live.ts`, `docs/phone-run-rules.md`), never seen by an Astra reviewer. Opus reviewers passed both parts.
- **Settled, not findings:** a run in which a phone's clock is set or the computer sleeps does not count and is repeated (user, D-457); the two blind spots that the page names; the hint decides nothing (D-450); rule 7 in its final form (D-461); each phone at least 298 s, one at least 300 s; a call accepted over 30 s before "connected" is not matched; Android 10 and 11 cannot pass rules 4 to 6. Open and known, MINOR: F-T-039-1921 to 1926 (`data/reviews/s4-4d2-table-opus-r5.json`).
- **Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only), folder `ship/reports/review-artifacts/T-039/`: `pr-t039-s4-4d2-simple-body.md`, `pr-t039-s4-4d2-table-body.md`, `s4-4d2-simple-review-brief.md` and `s4-4d2-b-r3-review-brief.md` (their sections "Judge"), `s4-4d2-review-brief.md` (ALL ITS RULES hold for you); `data/reviews/s4-4d2-astra-r1.json` with its reproductions in `s4-4d2-astra-r1/`; D-450, D-457, D-460, D-461.

## Judge, in this order
1. **1601 to 1611: fixed, or gone with the decision?** Each with its status.
2. **Play the reader:** six to eight NEW records from the program's test world, each with one broken or unseen thing, and one or two good ones. Judge only from table and page, then compare. A bad or unknown record that a careful reader would pass is a MAJOR; so is an ordinary good run that must be called bad.
3. **Times in an undisturbed run:** ever narrower than the truth? A disturbed run: always noticed (except the two named cases), never compared with a limit?
4. Nothing private in record, table, live lines, errors. Every process ended and waited for. Nothing asked after Ctrl-C.
5. The one database statement against a schema of your own on the local test database, if permission is given.

- Economical: your account has little left this week. One plain command per run, single files, one worker; no full suite (376 script tests are green). First in every evidence text: `[missing context]` or `[ordinary mistake]`. "status": open, fixed, not-fixed, regressed; "decision" stays null.
- Your files only in `data/<name>` at the ROOT of your folder; the files of others stay unread, also `projects/yaarian/data/red` and `projects/yaarian/data/faults`.
- **The user may be testing with two phones on this computer** (folder `t-039-201-review-opus`): never touch that folder, its processes, lock files, ports (3000, 8081, 17880, 17881) or the adb server. No phone, no real `adb`, Docker, LiveKit or Metro.
- Finish with the result file and a short message: verdict, your records with "built in / marks / judged", findings by ID, what you did not verify.
