# A7u: the last small faults of the joined app (only after the user's yes to question 54, D-554)

Part of: the app for the first small test (`docs/project-map.md`). Tasks T-048, T-052, T-054. Branch `agent/T-051-app-last5`, on its head `d39141f3`. Results in the main checkout `/home/fraz79/projects/paseo-trial-repo`, read only: `data/reviews/t0{48,52,54,55}-last5-{O,astra}.json`; reproductions `ship/reports/review-artifacts/T-051/last5-opus/` and `last5-astra/`. Read `docs/lessons.md` Parts C and D, D-549, `docs/client-sync.md` sections 1 and 5, `a7r-brief.md`, `a7s` in the small-slices brief beside this file.

| Id (T) | What must be true |
|---|---|
| 579 (048) | "Close" at the practice card or at an ended call gives up only the text of the form at that place, and the person's fallback text only if it is the one shown there. Every other kept text of that person stays |
| 662 = 692 (048) | A status question that belongs to another sign-in neither counts for the present one nor swallows its doubt: the new sign-in asks with its own key. Count and answer are bound to the sign-in |
| 700 = 694 (048) | `signOut()` ends the doubt; no timer of it is left |
| 640 = 631 (052) | A page that is dropped does not swallow a refresh that is due (`DiscoveryScreen.tsx` line 88 returns before the check of lines 97 to 100) |
| 73 = 146 (054) | The hello or question is remembered at the TAP and forgotten on a failure other than a conflict; every open profile of the person in this sign-in sees it; only a list asked for AFTER the answer may take it back. The memory lives as long as the sign-in, not as long as the drawn app |
| 147 (054) | No hello beneath "They've already asked you.", and none to somebody who is a friend already while the list loads |
| 690, 691 (048) | The late thanks is said once after another form closes (`SignedInApp.tsx` line 250 out, tried by the reviewer), and it is spoken (`live`) |

**First commit: the two reviewers' reproductions of these points as red tests**, unchanged where they can stand in the suite. Then the repair. Nothing else is touched: no other finding, no wording, no switch, no contract.
**Faults, one by one,** jest's cache off, proven loaded, taken back, in a table: one for each condition you add (at least: the sign-in not compared; the count not reset; the end of the doubt left out; the refresh check left out on a dropped page; remembered only with the answer; not forgotten on a failure; the memory emptied by an older list; Close gives up every text; `live` left out).
**Size:** about 60 product lines; past 90 stop and tell me.
**Rules:** no older test is changed without my yes (send file, line, old and new). Touched tests, typecheck, lint of touched files; no full run (I do it). One test run at a time, 2 workers. Plain short commands: no heredoc, no `sed`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; a dcg block: stop, report the code and the command. No fetch, install, PR. Public repository. Trailer `Co-Authored-By: Gemini Helium <noreply@google.com>`. Push. Text `data/pr-t051-a7u-body.md`, "not verified" first.
Read-back first (five lines), then wait for "go".
