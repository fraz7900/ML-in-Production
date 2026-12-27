# F7f, fresh Opus review at 7a00f449

From the worktree root, Node 24, Postgres and Redis on 127.0.0.1, database `yaarian_f7fo_test`:

```sh
node data/f7f-o/replay.mjs lost stray strayOld noInsert
node data/f7f-o/replay.mjs truncated caller friendList
node data/f7f-o/replay.mjs slowErase slowLate slowReport slowBlock
projects/yaarian/node_modules/.bin/tsx data/f7f-o/drop.mjs
```

The runner edits one fault at a time, uses one worker and `--no-fsModuleCache`, writes a load marker to `<id>.loaded`, and
restores in a `finally` with a byte check against the commit. Results are in `runs.log`, output in `<id>.log`.

| Id | What it does | Result |
|---|---|---|
| lost | First refused report waits 320 ms and answers 204 without a row (same as `lost.raw`) | red, clock 308 |
| stray (own) | First refused report waits 320 ms, answers 404 but a row is stored | red, clock 309 |
| strayOld | The same fault on the clock file of f83d2675 | green, so the new check is what catches it |
| noInsert (own) | First report in the "report" order answers 204 and never reaches the INSERT | red, clock 330 |
| truncated | GET messages drops the oldest message | red in cases 1, 2 and 9 (`openView`); case 1 run for "L blocks" only |
| caller | Call report takes its limit from the caller | red in 10 of 12, story 240; the two blocks stay green because they use `removed_at` |
| friendList | GET /v1/friendships always answers an empty list | **green in cases 1, 2 and 9: F-T-052-874** |
| slowErase | No fault. Attempt 1: 400 ms before the first look. Attempt 2: 320 ms before the report | green, third attempt counted |
| slowLate | No fault. Attempt 1: 320 ms after the last look at the lock. Attempt 2: 235 ms before the report | green, third attempt counted |
| slowReport | No fault. The first report needs 2.2 s to reach its INSERT | green, second attempt counted |
| slowBlock | No fault, case 4 "during". Attempt 1: 400 ms before the first look. Attempt 2: 320 ms before the block | green, third attempt counted |

Unchanged source: story 18/18 in 27.6 s (`green-story.log`), clock 12/12 in 11.3 s (`green-clock.log`), typecheck and lint
clean. Load average during these runs was 3 to 5 on 16 cores; no run was red without a planted fault.

Not run, as agreed: the erase folder, the lock scan, and `early`, `never`, `suspension`, `n2`. The builder's results for those
four are from the text before its last check was added.
