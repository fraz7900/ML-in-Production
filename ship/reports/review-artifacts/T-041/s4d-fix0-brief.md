# T-041 S4d: four points before the reviews (D-346)

You know this slice; no read-back. New commits only: `agent/T-041-s4d-occupancy` from `499c1b09`; `agent/T-041-s4d-config` takes it in by a merge.
These come from your own open points. Good that you named them.

1. **Never early (your point 1).** The user chose 30 seconds; 28 is not that. The wait counts from the moment the FIRST short answer arrived to the moment the LAST question was asked, so everything in between was seen. So that an ordinary wait does not grow by a whole look because of a few milliseconds, the limit has a tolerance of 250 ms (29.75 s), as a named constant with this reason. Tests: answers of 20 ms: ended with the 11th look, as before; the last answer takes 2 s: not ended by this look, but by the next; a slow first answer: counted from its arrival. Say in the text what a lone person now waits at the least and usually.
2. **End reason (point 2).** A call whose deadline has passed is not the loop's business: under the lock the loop leaves it alone, and `expireCall` ends it as `time_up`. Test for practice and friend.
3. **Logs (point 4).** The line for a failed pass and the warning for a slow pass each at most once a minute while the state lasts, and once when it is over, with fixed codes. No ids.
4. **README (point 6)** in the config branch: what the flag does, that staging and production refuse it until the logged test (D-302), and that one server instance is assumed (M1).

Points 3, 5 and 7 stay as they are and are named in the text: the slow clean-up goes to the time after S3c is merged.

Typecheck, lint, `occupancy`, `config`, the join and sweep files and the scans; `bash scripts/check.sh`; at most 2 workers. No second full run needed. Push each branch once; text up to date. Commands as in D-331. A blocked git command: report the code and wait. No `git fetch`, no install. Do not run `shipctl report` again: T-041 has more slices, and one replaces the other's report. Finish with a short message: both heads, results.
