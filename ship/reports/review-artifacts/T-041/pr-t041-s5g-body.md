## T-041 S5g: the two server lines joined, and the small points of the joining

Branch `agent/T-041-s5g-joined-trunk`. Calls and practice calls are still switched off. Critical area (`calls/**`, `rooms/**`). No migration, package, lockfile, setting or `packages/shared` change beyond what the two joined lines already hold.

## What joins
`f96cd1d4` (everything joined on 2026-12-23, closed accounts and the last S5c3 slices) and `agent/group-p2` `5406ee07` (groups P1 and P2 with the final S5c1 and S5c2), by an ordinary merge.

## Conflicts
- `services/backend/README.md`, "A call that may not go on ends": P2's corrected text on the pass time and on when a block waits is taken. From the other side stay the examples (token request, hang-up), the measured seconds and the line "A held call row costs …". The sentence "One pass ends at most 25 calls" is dropped, since a pass now works through the whole list.
- `calls-end-races.test.ts`: two separate blocks of new cases at the same place (the closing beside each writer; the forced orders of the loop). Both kept.
- `calls-held-row.test.ts`: two separate blocks of new cases (the 4 s count from the row; the late reply and signing). Both kept. One comment had two wordings of the same fact.

Merged by Git without a conflict and checked: the helper of `calls-must-end.test.ts` still sets what migration 029 requires.

## Small points
| Finding | Change | Test |
|---|---|---|
| F-T-041-1661 | A removal that ran out of time ends the pass before anything else is signed; no attempt is counted | new: "removals out of time pause, also when the next signing fails" (stale room, whole close) |
| F-T-041-1741 | The S5b case waits for the rings to go out; 10 s limit, under the 12 s it took | the case itself: red with the old setup |
| F-T-041-1742, 1761 | The two "ring runs out as … blocks" cases answer the block while the ring-out is uncommitted | they pass with the 3 s loop switched off, and are red when the block waits for the held row |
| F-T-041-1641 | "signing is 600 ms late" uses answers of 1.1 s | red when the question is asked before the signing |
| F-T-041-1522 | The retry helper times the request that answered 503 | new `test-call-ends.test.ts` |
| F-T-041-1521, 1722 | Lock scan: quoted values are stepped over; a written `\n` with two backslashes is no line break | two new cases |
| F-T-041-1721 | E-string with an escaped apostrophe named as a known limit | comment |
| F-T-041-1723, 1743 | Comments | none |
| F-T-041-1744 | `app.ts`: counted again. The users listed are right; more than 3 can be wanted, and the comment now says what then happens. No size changed | none |
| F-T-041-1745, 1763 | README: the loop ends the call if the block skipped the row | none |

## README numbers, measured again
A small script outside the repository: a repair holds the call row, the caller's token request waits for it, and then a block is sent; a local fake LiveKit answers every request after the given time. Three runs each:

```
answers 1600 ms: stored 4.8 / 4.8 / 4.8 s, answered 9.6 / 9.6 / 9.6 s (204), token 503, call ended
answers 1900 ms: stored 3.8 / 3.7 / 3.8 s, answered 9.5 / 9.4 / 9.5 s (204), token 503, call ended
```

With 1.9 s answers the repair now pauses one request earlier than when the text was written (5.7 s and 11.4 s then).

## Results
Run locally at `4326f222`:

- Backend suite: 2135 passed, 10 skipped (166 files passed, 1 skipped), 552 s
- Shared tests: 368 passed
- Mobile suite: 2179 passed, 10 todo, 160 suites
- Typecheck and lint: passed
- `npm run test:e2e`: passed (8 script tests, 23 checks)
- `scripts/check.sh`: passed (69 tests, then 83 passed and 1 skipped)

Changed in an existing test beyond the points above: the S5b case now makes both calls ringing and accepts one after its push.

## Limits
- The measurement uses a fake LiveKit on one developer machine.
- The maintenance pool was counted from the code, not measured under load.
- No Android build and no test on a phone from this branch; GitHub's checks have not run.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
