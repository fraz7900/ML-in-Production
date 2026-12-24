# T-041 S6b2: a block and a closed account end open practice requests

Branch `agent/T-041-s6b2-block-closing`, stacked on S6b1 (`b4c1f5dc` merged). Practice calls are switched off.

## For users
Nothing yet. Once practice calls are on: a block, or the closing of an account, ends the open requests it touches. The asker reads what they read after "Not now". A person who was never shown a request learns nothing of it.

## What changes
- **Block:** the open requests of the two are taken by id, `FOR UPDATE`, then stored as `withdrawn_block`, or `expired` if their time was over. Before, one `UPDATE` took them in no fixed order and told nobody.
- `talk.request.updated` goes to both, never to the person asked by a held request.
- **Closing:** the open requests of the closed account end as `withdrawn_closed` or `expired`, after the friend requests and before the call. Only the other person is told, and never the person asked about a held one.
- Both wait for a row that another is writing.
- `USED` is unchanged: a request needs a saved profile on both sides.

## Tests
`talk/block-closing.test.ts`, 34 tests, orders forced with locks and seen in `pg_locks`. The calls of the "call and request together" tests are put in by hand, as there is no accept yet. Each fault below turns at least one test red (`--fsModuleCache=false`):

| Planted fault | Red tests |
|---|---|
| rows not taken by id | 2 |
| held rows skipped instead of waited for | 8 |
| never `expired` | 4 |
| a closing stored as a block | 6 |
| a block ends one direction only | 4 |
| a closing ends sent requests only | 12 |
| the closed account is told | 5 |
| the recipient of a held request is told | 5 |
| no end at a block | 12 |
| no end at a closing | 12 |
| closing: requests after the call | 1 |
| block: requests in a transaction of their own | 1 |

## Results
- Full backend suite: 175 files passed, 1 skipped; 2368 tests passed, 10 skipped.
- `npm run test:e2e`, typecheck, lint, lock scans and `bash scripts/check.sh` pass.

## Limits
- 408 lines added, 12 removed (376 added in the new test file): above the 320 estimated and past 400.
- A block and a closing now wait for a request row in a fixed order. A block has no time limit of its own for that wait, as before.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
