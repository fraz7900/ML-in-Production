# Replay of the Opus review (O) of aff002ca572fce5f6dc29f2fa9e55d3982492585

From the root of the worktree. First `node data/k3p-o/prep.mjs` (copies the saved probes), then:

`TSX_DISABLE_CACHE=1 node --import ./projects/yaarian/node_modules/tsx/dist/loader.mjs data/k3p-o/runner.mjs <job> ...`

A job is `<label>:<probe>:<-t filter>:<fault or at-commit>:<staff test files>`. The runner creates `yaarian_k3po_test` on
127.0.0.1, drops it by its full name and writes `logs/<label>.log`. File cache off; faults and older commits are planted while the
module loads and leave a mark in `marks.txt`. tmux only with `-L k3po_...`. No tracked file is changed.

The first two batches ran one after the other. Later ones ran up to 8 jobs side by side, each with one worker and every suite in
its own schema (the older brief says one run at a time; I was told to shorten the runs). No terminal test failed by time.

| Job | Expected |
|---|---|
| `own:own` | A and B green (840, all ways out); C red (820), D red (821) |
| `own-ad5d:own::at-ad5d066c`, `own-27db:own::at-27db3829` | A red on both, B red on 27db3829, C and D red on both |
| `terminal:tty`, `owntty:owntty` | 7 and 2 green |
| `entry2:entry routes2:routes code:code state:state refusal:refusal more:more progress:progress said:said` | green |
| `loops:loops` | red: "reader returns" (783, known), "missing declined report" (the report is really gone, no finding) |
| `sweep:sweep`, `sweep-27db:sweep::at-27db3829` | green; judge the lines TWICE and LOST. Head = base without the 12 lines of 781 and the LOST lines of 785 |
| `k3n-27db:::at-27db3829:k3n-repro` | 10 red (780, 781, 761, 435, 760, 785) |
| `k3p-ad5d:::at-ad5d066c:k3p-notice` | 3 red; the real-terminal test starts a child process, which the older code does not reach |
| `clean-a` to `clean-c` | 167 green |

What is left in the sweep at the head is the same at 27db3829: "It could not be read." twice after two failed readings, and
"Nothing was done." gone from the menu after a lift that was refused and two failed readings.

## Changed in my copies of the saved probes (`prep.mjs`)

- Names: database, folder, tmux socket.
- `routes`: "cannot be read" is now "could not be read" (792, on purpose).
- `routes` ("780 committed ...") and `entry`: they looked for the page on the same screen as the menu. K3p clears before the page, on
  purpose, so they look for it on its own screen. What they count is unchanged. Unchanged they are red (`logs/routes.log`,
  `logs/entry.log`).

## My faults, each proven loaded

| Fault | First red test |
|---|---|
| clearedAfter | k3p-notice 840 (three), k3o-once 790 (two) |
| noticeForPage | k3o-once 790 |
| prefixLost | k3n-repro 781 |
| ownLineKeepsState | k3n-repro 761 |
| listForgets | k3n-repro 785 |
| closedBioAsText | k3l-fresh 391, k3j-repro 171 |
| forgottenEarly | k3k-repro 691/710 |
| swallowReport (841, Astra's) | k3o-once 792 |
| neverForgotten, newForgets | **none** (822) |
| swallowAccount, swallowBio | **none** (823, 055-445) |

The faults without a red test ran over the other staff tests that reach the menu in the same process (`survivors.mjs`), not over the
terminal tests, which start a child. Labels `seen-*` show that my or the saved probes do see them.
