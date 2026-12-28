# T-052 S5, round 2, fresh second Opus: PASS

Head `aff974315237ff9870a47163804bb6206e9ee1e1`, round-1 head `938cfa68522051c42415e83771f3d740f80777a6`. Result: `result.json`.

## Findings
- **F-T-052-1380: fixed.** 1381 and 1382 stay open on purpose (MINOR).
- **F-T-052-1660** MINOR, new, `[missing context]`, `lock-sites.ts:776`: `db.ts` and `call-step.ts` can hand `lockErasePair` on under another name, and the scan stays green. Mostly the known rest of F-T-052-1604. Repair in S6c or later, not here.

## The points of the brief
1. **Word for word:** yes. Both files have the same git blobs as at `a3558091`. S6c round 1 found the rule's gaps (F-T-052-1604); its round 2 checked the repair and the typed-constant case.
2. **The rule** (`ways.txt`):
   - Refused: import alias, namespace import (also by string), dynamic import, re-export from a third file, the function passed as a value, and the raw exclusive key in a route in seven spellings.
   - Not refused: see 1660, and the raw shared pair key.
   - Refused although right: the name inside a string, and the helper's statement over two lines. Both are known from 1604; they fail loudly.
3. **Nothing else changed:** one commit adds the test (63 lines), one adds the rule (17 lines).
4. **Opus only:** next section.
5. **Faults,** each printed `APPLIED`:

| Fault | Result |
| --- | --- |
| The rule looks for a call of the helper, not its name | red, 1 of 12, AssertionError, "under another name" |
| All of `safety/` may name the helper | red, 1 of 12, AssertionError, "refuses it in safety/routes.ts" |
| The helper joins `account_a` twice (product code) | scan green; red in `call-step.test.ts`, 1 of 15, AssertionError, "takes only this pair's friend calls ..." |

## Point 4
**Same answer: yes** (`answers.txt`). Seven requests (read, token, end, accept, decline, cancel, report) for caller, callee and stranger, with the pair ended by block, deletion, a new account on the same phone, or suspension, by either side. That is 168 groups of old, erased and never: status, body, headers and log line are equal in all. 126 are 404; in the other 42 the person asking is signed out or suspended, and every id gets the same 401 or 403.

**Same time:** no difference found that a person could use, but the clock alone does not prove it.
- The first Opus's probe is right as far as it goes: only the token door, only the caller, one never-existing id (so no noise level), and a fixed rotation. I wrote my own.
- Head, 40 s: load 13.9 to 12.5 on 16 processors, only 79 turns. Two never-existing ids already differ by up to 1.08 ms in half a run. No cell is clearly above that. Token door, caller, old minus never: 0.89 / 0.85 ms, but erased minus never, where neither has a row, shows 0.92 / 0.62 ms in the same cell.
- Main's token door, 18 s, load about 11.5, 234 turns: old minus never 1.20 / 1.18 ms (caller) and 1.51 / 1.09 ms (callee), against noise of at most 0.18 ms. That was a usable difference on main, and this slice removes its cause.
- Without a clock (`statements-head.txt`, `statements-baseDoor.txt`): on the head every route sends the same list of statements for old, erased and never, in 9 of 9 cases. With main's door the token route sends one more for an old call, for caller and callee.
- What is left is inside one statement. PostgreSQL's own median for old against never: read 1.27 / 1.16 ms, token 0.90 / 0.68, end 0.68 / 0.52. Erased and never are within 0.06 ms. For read and end this is the same code as on main, so pre-existing.

**What somebody who blocked or was blocked can conclude from a call that is gone: nothing new.**
- For 48 hours both still read it as `ended`, with the same answer after a block, a deletion or a new account on the same phone. After that both get 404, and the erasing changes no answer.
- In principle one thing is left: a suspended person's call stays in the table (`not_due`), while a blocked or deleted person's call goes. The 0.1 to 0.2 ms above would tell these apart only for somebody who kept the call id and could measure that finely. I could not show it from outside, so it is no finding. A lifted suspension shows itself anyway (D-523).

**Log lines: none names something it must not.** The app logs method, route pattern, status, duration and a fixed word. No call id, pair id, account id, sign-in or handle stood in any captured line. The step writes no log line.

## Checks
- `src/lock-sites*`, `src/safety/erase`, `mint-precheck.test.ts`, 2 workers: 684 of 685 passed. One case of `f7-story.test.ts` ran into the 15 s limit at load 12. The file alone, limit 60 s: 18 of 18, that case 5.9 s. The repair does not touch it. `app-wiring.test.ts` was green.
- Backend typecheck and lint: exit 0.

## Not verified
- The whole suite, and typecheck and lint of the other workspaces.
- Timing on a quiet machine or over a network. A difference below about 1 ms on the head is not excluded by the clock.
- PostgreSQL's own server log: by reading, a refused foreign key could put an opaque call id there. Not tried.
- The red run of `34de38ac`: I read the builder's report and ran my own faults instead.
