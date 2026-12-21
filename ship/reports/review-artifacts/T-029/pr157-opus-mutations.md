# PR #157 Opus round-1 second review: reproductions and mutations (head b9df518, base a6aa352)

The review copies were `git archive` copies under `<worktree>/data/` (dcg blocked an in-place `git checkout <ref> -- <path>`).
- `data/base7a` = 7a7018d, which has the base production code (verified identical to a6aa352 for app.ts, consent/, logging.ts) plus the new tests.
- `data/headmut` = b9df518.

`pr157-opus-mut.py FILE OLD NEW -- VITEST_ARGS` applies one textual mutation, runs vitest and always restores the file.

## Each ID's test, before and after the fix
| ID | test | 7a7018d (base code) | b9df518 |
|---|---|---|---|
| 1581 | pr155-r2-astra.test.ts | FAIL (cursors ["","f0099"] x3, tail never run) | PASS |
| 1582 | consent-notice.test.ts -t P-deadlock | FAIL ("1582 final stamp assertion must be exercised") | PASS |
| 1591 | notice-log.test.ts (2 tests) | both FAIL (no warning line) | PASS |
| 1881/1891 | test-db.test.ts -t "releases a block" | test-only change; checked by the mutation below | PASS |

The first runs of P-deadlock and notice-log hit a 15 s `beforeAll` HookTimeout (DB contention). Both passed when rerun alone.

## Extra cursor tests: `pr157-opus-cursor.test.ts` (copy into services/backend/src)
- Full refusal keeps the cursor, and the next sweep with room resumes from it with the full page. Passes on both revisions.
- An empty page wraps. Passes on both revisions.
- With random room of 0-59 per sweep over 637 ids, no id is skipped and no wrap happens before every id was accepted once. base: FAIL ("wrapped at tick 13: expected 545 to be 637"); head: PASS.

## Mutations at head
| mutation | test | result |
|---|---|---|
| job never writes `announced` (notice.ts:196 guarded off) | P-deadlock (as in PR) | **survives (PASS)**: F-T-029-1621 |
| same | P-deadlock with `pr157-opus-1621.patch` | killed |
| rate limit line removed from warnNotice | notice-log | killed (both tests) |
| `notice_dropped` removed from the errorCodes allow-list | notice-log | killed |
| app.ts onError not wired to warnNotice | notice-log | killed |
| sequence advanced once before `second = open()` (Astra 1881 skip) | test-db "releases a block" | killed |

`pr157-opus-1621.patch` was made with `git diff --no-index`, so its b/ path has a `data/headmut/` prefix. Apply it with
`patch projects/yaarian/services/backend/src/consent-notice.test.ts < pr157-opus-1621.patch`.

## Scope
- `git diff a6aa352 HEAD -- projects/yaarian/packages` is empty.
- notice.ts changes only the NoticeQueue class: no lock, FOR NO KEY UPDATE, or findNoticePairs/S0-7 SQL line changed.
- `lock-sites.notice.test.ts` passes (13/13); typecheck and lint are clean.
