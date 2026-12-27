# Replay of the F7e delta review (T-052, O), head f83d2675

From the root of the worktree. Database `yaarian_f7eo_test` (made when missing, dropped by `clean`). One fault at a time: each changes `chat-step.ts` and puts it back in a `finally`.

- `bash data/f7e-o/check.sh build`, then `test src/safety/erase/f7-story src/safety/erase/f7-clock` (30 green), `typecheck`, `lint`
- 873: `node data/f7e-o/faults.mjs n2` (10 red, 2 green)
- Own faults: `node data/f7e-o/faults.mjs text dtext time row` (10, 2, 10 and 10 red). `dtext` changes only the copy in D's own report: red in the two block cases alone
- Clock changes: `bash data/f7e-o/check.sh zone` (0 differences)
- `bash data/f7e-o/check.sh clean`

Results: `faults-result.txt`; proof that each changed module ran: `marks.txt`; logs `green.log`, `fault-*.log`, `zone.log`, `typecheck.log`, `lint.log`, `clean.log`.
