## T-053 K3a4: the rest of the K3a reviews

Base: K3a3 (`6b9ad9cc`). No migration, no change in `packages/shared`, no package.

### What it brings, with its test (all in `staff/rest.test.ts`) and fault
| Finding | What holds now | Test | Deliberate faults |
|---|---|---|---|
| 321 | A line of the list says how many reports are unopened and whether any is preserved, over a person's accounts. | unopened and preserved | unopened-none, preserved-of-one |
| 323 | Each urgent category goes first; a flood by one person over several accounts is one line. | the three categories, the same test as above | minor-not-urgent, threats-not-urgent, flood-by-account |
| 324 | The reader's account must have a living account on its line. | refuses a reader's account | gone-is-ok |
| 325 | Words that people wrote carry a type that only `framed` takes. | typecheck; the expectations in `read`, `report` and `truth` tests | none: a compile-time property |
| 327 | The number of reports about the reader comes with the time until which the longest is kept; closed ones are not counted. | until when the longest is kept | kept-until-none, closed-about-you |
| 322, 341 | Missing tests: in force over every account of both phones; one report with what was decided and found. | the two dense tests | force-one-account, force-one-sender, force-anybody-blocks, asks-named-only, call-answered, block-either-way, people-by-account, reporter-people, reporter-one-account, no-bans-or-lifts, no-end, no-result, never-preserved |
| 326 | The last page of 800 barred people answers within half a second. | the timing test | force-first-page (checks that the last page is the last one, not the time) |

22 faults, each loaded (`APPLIED`, `--fsModuleCache=false`) and each red.

### Results
At `0e4f5155`: staff, auth, safety and lock scans 939 passed; typecheck, lint and `check.sh` pass; full backend suite 2935 passed, 10 skipped (202 files, 1 skipped, 676 s). 240 changed lines.

### Limits
- The timing test passed before this change (the repair is in K3a3); it guards against a regression and depends on the machine's load.
- Words from people are wrapped as `{ unframed }`; code that reads the property directly can still print it. The type stops passing it as a string by accident, not on purpose.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
