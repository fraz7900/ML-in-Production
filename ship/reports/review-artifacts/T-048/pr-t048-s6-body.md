## T-048 S6: strangers no longer find an account without a sign-in

Branch `agent/T-048-s6-hidden-without-sign-in`, on top of S4b (`ad974aec`).

An account whose owner signed out, or whose sign-in ran out, cannot answer anybody. Strangers no longer find it: it is missing from discovery, and its profile and a new request to it are 404, as for an unknown, blocked or closed account. Friends and the two people of a pending request (a held one too) see it as before.

### What it does
- `shownSql` (`db.ts`) is the one rule: a live sign-in, or connected. Discovery, the profile read and the new-request check use it.
- The new-request check needs the same two exceptions, so a friend or somebody with a pending request still gets 409 as before the sign-out, and only a stranger gets 404.
- The seed gives each sample profile a sign-in whose token nobody has (random, only the digest is kept). It does so only for an account with a handle of the seed list, no install hash and no sign-in of any kind. That also covers samples of an earlier seed.
- README: what strangers and the connected see, the two accepted limits, and that a sign-out the server did not hear of changes nothing until the year is over.

### Review findings carried here
| Finding | What changed |
|---|---|
| 201 | The line rule asks whether the person is in a set that does not depend on the person, so PostgreSQL reads it once. It gives the same people as the old form (20,002, 19,984 and 19,984 people for the three viewers below), and the S4 tests pass unchanged. |
| 202 | README: stop the newer server, then run the statement, then start the older one. |
| 51 | The index test also checks `sessions_by_account`, its table and `(account_id)`. |
| 52 | The test's title says what it checks, and the limiter key's time to live must not be negative. |
| 221 | README: a sent request always counts as use; a received held one never does. |

203 is not here: the S3a fix does it.

### Speed of discovery
The app's database connections now start with `-c jit=off` (`createAppPool`, D-400). Through the app itself, with the SQL that `GET /v1/discovery` sends, 20,000 people and a viewer with 2 closed accounts (median of 15 runs):

| Page of 20 | before S4 | after S6 |
|---|---|---|
| all match | 6.2 ms | 12.3 ms |
| no hits | 2.7 ms | 3.2 ms |

The 6 to 14 ms more at 20,000 people is accepted (D-400). An index that would let the list stop after one page is in the backlog. A URL with its own `options` replaces the pool's (that keeps the test schemas' `search_path`), and `app-pool.test.ts` covers both and the empty `options=` way out for a pooler.

**How the choice was made** (before `jit=off`): 20,000 people, one page of 50 with no filter, median of 15 runs in ms. The viewers: no closed account; 2 closed accounts with 40 blocks; 60 with 1,200. "EXISTS" is what this branch does, "set" is the sign-in written as `id IN (SELECT account_id FROM sessions ...)`.

| JIT | Case | before S4 | S6, EXISTS | S6, set |
|---|---|---|---|---|
| on (default) | first page | 6.5 / 8.3 / 8.9 | 40.6 / 61.7 / 68.2 | 12.3 / 19.9 / 20.9 |
| on | no hits | 3.3 / 4.0 / 3.4 | 30.6 / 33.7 / 33.0 | 4.9 / 4.8 / 4.9 |
| off | first page | 5.9 / 8.5 / 9.4 | 11.8 / 20.4 / 22.9 | 11.9 / 20.1 / 22.5 |
| off | no hits | 3.0 / 4.2 / 3.5 | 3.7 / 4.8 / 4.4 | 3.9 / 4.9 / 4.3 |
| on | one person | 0.40 | 1.03 | 4.63 |

After S4b and before the 201 repair the first page took 473 / 346 / 19,085 ms (median of 5, while another suite ran).

- **Why EXISTS is slow with JIT on:** the planner estimates the cost as if it asked once for each person (171,000 against 1,900), which switches on JIT compilation (105 functions, 27 ms in one run). It then runs the other plan, which reads all sign-ins once.
- **The index:** `sessions_by_account` is used for one person. The list does not use it: it reads all live sign-ins once (19,043 rows, about 1.5 ms).
- **The set form** reads all sign-ins for every profile read and request check. When they no longer fit the hash memory, the list reads them again for each person (shown with `work_mem = 256kB`: estimated cost 9,095,000). EXISTS falls back to the index there.

### Changed existing tests
| Test | Old | New | Why |
|---|---|---|---|
| "keeps the id and its hash out of every other column, ..." | title; time to live at most 60 | new title; 0 to 60 | 52 |
| "keeps the hash index partial and has both line indexes" | three indexes | four, each with its table | 51 |

No other existing test changed: the full suite on the first version of S6 had no red test.

### Tests
`shown.test.ts` (9 tests) was written after the first version of the code, which the list of red tests needed. So none of them was red first; these deliberate breakages show what they catch:

| Breakage | Red |
|---|---|
| List and profile without the rule | 4 |
| New request without the rule | 3 |
| No exception for the connected | 7 |
| A held request does not connect | 1 (sender of a held one) |
| A run-out sign-in counts | 1 (run out) |
| A run-out pending request connects | 1 |
| A removed friendship connects | 1 |
| The seed touches a phone's account | 1 (seed) |
| The seed adds a second sign-in | 1 (seed) |
| `sessions_by_account` on another column (51) | 1 |
| Limiter key without expiry (52) | 1 |

`app-pool.test.ts` (3 tests): with a plain URL `SHOW jit` answers `off` (red before the change); a URL's own `options` keeps its `search_path`; an empty `options=` sends none.

### Accepted limits
- A new request tells a stranger with the id the same for signed out, unknown, blocked and closed (404). Somebody who saw the account before can notice that it is gone.
- A sign-out that the server did not hear of changes nothing until the sign-in runs out, after a year.

### Checks
At `d1b13879`:
- Full backend suite (`--maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`): 144 test files passed, 1 skipped; 1615 tests passed, 10 skipped, 0 failed, no time-out.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh` (83 passed, 1 skipped): pass.
- First version of S6, full backend suite: 1603 passed, 0 failed, so no existing test needed a change for the rule itself.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
