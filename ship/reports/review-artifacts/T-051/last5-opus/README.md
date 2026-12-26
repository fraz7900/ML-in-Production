# Review O (Opus) of the joined app, d39141f3

Run everything from the root of the worktree, one at a time.

- `node data/last5-O/run.mjs o_report` runs one of my probes: `o_touch`, `o_refusal` (`SEEDS=3000`), `o_report`, `o_landing`,
  `o_profile`, `o_whole662`, `o_more`, and `loader-orders`. The log is `log-<name>.txt`.
- Rows that are red on purpose (they reproduce a finding): `o_report` D7 (579), `o_more` C1 (579), N1 (T-048-692), P1 (T-052-631),
  `o_profile` V4 (T-054-146). The two random rows of `o_refusal` are red because they are strict: they also count two
  questions that the server answered in reverse order, which the app cannot know.
- `node data/last5-O/faults.mjs <log> <faults> <regex>` plants faults (`app-last-q/faults5.js`, `faults6.js`, and the older lists) one by
  one in memory and runs the app's own tests; "never put in" would say that a fault was not loaded.
- `node data/last5-O/harm.mjs <probe> <faults>`, then `node data/last5-O/harm-read.mjs`, shows which unnoticed faults do harm. (The
  counts that `harm.mjs` prints itself are wrong, it does not recognise red rows; only `harm-read.mjs` counts.)
- `faults-auth.txt` is a broken run (out of memory, too many faults in one process) and says nothing.
- `write-results.mjs` writes the four files `data/t0??-last5-O.json`.
