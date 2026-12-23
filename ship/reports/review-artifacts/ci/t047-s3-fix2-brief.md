# T-047 S3, fix pass 2: the last narrow pass (D-441)

The first Astra review found that two of your steadier tests have become weaker than the old ones. Findings F-T-047-181 to 186 in `data/reviews/t047-s3-astra-r1.json`; its tests and `review.md` in `ship/reports/review-artifacts/T-047/s3-astra-r1/` (main checkout, read only). 141 and 142 are fixed.

**The idea behind both repairs:** do not judge the time that passed, judge the LIMIT that the server gives each wait. That limit must be what is left of the whole budget, and a busy computer cannot change that. The generous time limits stay, only for "it ends at all".

1. **181** (`join-removal.test.ts`, uncertain listing): see the `lock_timeout` that the server sets for the second wait (for example through the pool that the test hands to the server, or a second look into the database while it waits; you decide). It must be at most the budget minus what the first wait really used. A server that gives each wait the whole 650 ms again must turn the test red also when the second lock is let go 160 ms, or 1 s, late.
2. **182** (`pr139-r3-repro.test.ts`, 1421): the limit set for the plain read is at most the budget; the reviewer's fault "one second more" (`consent/era-extra.ts`) must turn it red. The same for any other limit in this file that you had widened: name them, and what notices an extra second there.
3. **183** (`pr139-r2-repro.test.ts`): if the same idea makes the second observation independent of when the parent looks, do it; otherwise say plainly in the text that a look more than about 2.4 s late can still fail.
4. **184**: letting the locks go and closing the listener happen also when the look itself fails, each on its own; an answer that never comes ends with a message.
5. **186**: add the three places to the list in your text (`backend.test.ts:1986`, `consent-v3-routes.test.ts:323`, `consent-era.test.ts:159`); they belong to a later slice.
6. **185**: ten rounds under load for the five tests that changed after `e976f289` and for all that you change now, on the final version. Ask me before you begin: other work runs on this computer.

## Limits
- Test files only, about 120 lines; past 160 tell me at that moment. No existing check is weakened.
- Each old fault still turns its test red: list them, with the late variants of the reviewer.
- Branch as before, new commits on top, no rewriting; push once. Text `data/pr-t047-s3-body.md` brought up to date.
- Commands: plain and short, full paths, write tool for files; no heredoc, no variable in a redirect, no `rm`. Scratch only in `data/<name>`. A blocked command is reported, not worked around; nobody uses `dcg allow-once`. No fetch, no install. Nobody pushes to `main`, force-pushes or deletes a branch.
- Finish with a short message: head, lines, faults and results, the ten rounds.
