fix(yaarian): one waiting line in front of the sign-in, keys seen before go first (T-056, D-614, D-616)

Branch `agent/T-056-signin-line`, head `651702f5a89f`, on `agent/T-056-signin-end`.

**After round 2** (D-626): a waiter's end is taken from one reading of the clock; tests added for F-T-056-800, 801 and the number 8. Still open for the measurement on the real server (F-T-056-802): several known people with many requests each can delay or shut out newcomers.

**Fix pass 1** (F-T-056-730, 740, 741, 742): after 8 places in a row to the front the next goes to someone waiting at the back; an overdue waiter is refused at the handover; a refusal at the second look ends the priority; an answer older than a refusal does not restore it. With one person holding 16 to 100 requests in the air, every newcomer was served (in 32 to 472 ms). One flood window after the fix: 0 of 299 refused for the known person at 3,000 a second. The figures in the flood table below are from before the fix.

**Join with the file parts** (`agent/T-056-signin-line-join`, head `2b7b8619e2a3`): merges `cc52daa0e` without a conflict. After its round 1: our own `403 suspended`, such as at the save of an upload, ends the key's priority (F-T-056-845); the 300-strangers test holds the sign-in's connections until the chat request is in the line (846); the README and one comment say what is so (847, 840).
Checked there: shared build, typecheck, lint (old scratch ignored), `src/files src/auth src/admission.test.ts` (680 tests).

## Summary
During a flood of sign-ins with unknown keys, people the server has already seen sign in should stay served.
- One line in front of the sign-in pool: keys this process has seen sign in first, all others after them. At most one lookup fewer than the pool holds, so the revocation listener keeps its connection.
- One key holds at most 8 places in front and 8 at the back: 18 at once for a known key (2 running), 10 for an unknown one. 200 places at the back, 400 in front, one second at most; beyond that 503 with the log word of a full pool.
- A refused key loses its priority at once. Hashes are held in memory only, at most 10,000, and never logged. The order decides who goes first; every request still asks the database.

**Before the outside test:** `agent/T-056-names-few` must land too. The app's Requests tab reads one name per person all at once, which these limits would refuse in part.

`barred-routes.test.ts` now asks its routes one after another (same claim). No package, migration, contract or app change.

## Flood, on a developer computer (one run, 30 s a cell, no network)
| At 3,000 sign-ins a second | Without the line | With it |
|---|---|---|
| Person already known: refused, median reply | 7 of 299, 2.5 s | 0 of 299, 2 ms |
| Same, the crowd being 20 real keys | 42 of 299, 2.5 s | 0 of 300, 76 ms |
| Unknown keys refused (the crowd) | 7-8 % | 20-21 % |

As the memo expected for a known person. **The line does not help a key the server has not seen** (a new account, or after a restart): it is refused more often than before, though at once instead of after 2.5 s. At 1,500 a second nobody is refused either way. This computer is about 2.4 times faster than the memo assumed, so the flood was mild; the real server has to be measured.

## Test plan
- [x] The new tests are red against a pass-through line
- [x] Planted faults each turn a named test red
- [x] typecheck, lint, named test groups (408 tests), `sign-in-line.test.ts` 20 times in a row
- [x] Two fresh reviews (critical path `auth/**`) and the orchestrator's full run
- [x] Flood cells with and without the line
- [ ] The same on the real server

🤖 Generated with [Claude Code](https://claude.com/claude-code)
