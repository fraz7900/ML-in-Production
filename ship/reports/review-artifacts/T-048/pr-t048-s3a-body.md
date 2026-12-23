feat(yaarian): a phone may close its old account and make a new one (T-048 S3a)

**Must not reach testers without S3b.** Until then the new account starts without the blocks of the old one and against it, so a blocked person can come back, and there is no limit on how often a phone replaces its account.

## What it does

A phone that has lost its sign-in registers again with the same install id (`POST /v1/accounts`, new file `auth/replace.ts`).

| The phone's account | Answer |
|---|---|
| None | Registers as before |
| Suspended or banned | 403 `suspended`, one answer for both, nothing written |
| Never used (also after a lost reply) | Closed and replaced without a question; the same handle may be taken again |
| Used, request names no account or another one | 409 `conflict` with `Existing-Account`, nothing written |
| Used, request carries that value in `Close-Account` | Closed and replaced |

*Used* (`accountUsed`): a saved profile, a friend request sent, accepted or declined, or a report filed. The value is an HMAC of the account id; it is stored nowhere and never logged.

One transaction with 5 seconds for all attempts together: replacement key `(0, 0)`, the old account's key exclusive, read again, delete its sign-ins, close it, insert the new one. If what was read before the keys no longer holds, ROLLBACK and a new transaction, twice at most. A phone without an account takes neither key. `lock-sites.ts` allows `(0, 0)` only in `auth/replace.ts` and an exclusive account key only in `db.ts lockAccountForStatus`.

The README and the comment in 029 now say what `VACUUM` really does and that the first real database is made new after 029 (F-T-048-71, 72, D-358). No new migration, no dependency change; `packages/shared` holds only the orchestrator's S0.

**Size:** over the 400-line guide, but about 400 of the lines are one test file, and splitting would separate the code from its tests.

## Not in this slice

Copying blocks, the limit of three, ending the old account's pending requests (all S3b), held requests, hiding accounts, the app.

**What a friend sees in between:** the closed account is gone from the friend list, profile, discovery and chat, as after a block by it. Its pending requests stay pending: one it sent still reads `pending` for the recipient, whose accept or decline answers 404; one sent to it still reads `pending` for the sender, whose cancel answers 404. Both run out as any request does.

## For the reviewers

- **Judging the account as read before the keys** (passing the first read to `replaceAccount`) left all tests green at first. It is safe against closing the wrong thing, because the final `UPDATE` repeats `status` and `profile_set`: a stale read finds no row and restarts. What the `UPDATE` cannot repair is a refusal: a suspension lifted while the request waited would still get 403. A two-connection test of that case now turns red for this break.
- **Accepted:** an account that only ever filed a report counts as never used once the report is deleted (`REPORT_RETENTION_DAYS`). It holds nothing that anybody could miss.
- **Not tested:** that restarts stop after two (without the limit the 5 seconds still end them). The route's 5 seconds are tested as the constant; the expiry itself with a budget of 300 ms, so that other suites wait only a moment on the database-wide key.
- **For S3b:** its limit counts used accounts of a line, closed ones too. Once closing ends requests, a received pending one reads `declined`, so a closed account that was never used would then count as used. Whether it was used has to be kept at closing, or read another way.

## Changed existing tests

| Test | Old rule | New rule | Why it is not weaker |
|---|---|---|---|
| `account-lines.test.ts`: "answers the ordinary 409 to every phone already there…", now "finds every phone already there…" | 409 for a known, a banned and an old-server phone, in either letter case; no row added | The accounts are first marked used; known and old-server phone 409, banned phone 403; no row added | The same six requests still prove that the lookup by hash finds each phone (one not found would get 201 and add a row). That an unused account is replaced is in `replace.test.ts` |
| `account-lines.test.ts`: "keeps the id and its hash out of every other column, log line, reply…" | A second registration of the same phone: 409 | The same: 201 (the unused account is replaced) | The same search of all columns, logs, replies and limiter keys now covers the replacement path too; 409 and 403 replies of the test above are still in the searched replies |
| `backend.test.ts`: "registers an adult pseudonymous account…" | The same phone with another handle: 409 at once | The same 409, asserted after the profile is saved | It is still 409 and the next line still shows the first sign-in alive |
| `backend.test.ts`: "rate-limits repeated registration attempts…" | 201, four times 409, then 429 | Five times 201, then 429 | The same five are counted and the sixth is refused; all five answers are asserted |

Also one line of `lock-sites.pstatic-s5d2.test.ts`: the account `INSERT` is now expected in `auth/replace.ts`, and the test lists every production file that inserts accounts, which is stricter than before. Two other tests turned red only as a knock-on effect and are unchanged ("refuses a closed account that keeps a hash…", "charges the shared registration budget…").

## Checks

At `ed995c0c` (base `65ee82ea`, which is S1+S2 `47455062` plus S0):

- Full backend suite once (`--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000`): 140 files passed, 1 skipped (`webhook-stack.test.ts` needs `YAARIAN_WEBHOOK_STACK`); 1549 tests passed, 10 skipped, 0 failed.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- Test 3 (a late earlier registration) was written first and failed before the code existed.
- 22 deliberate breakages of the new code each turn `replace.test.ts` red (21 in one run, the last after its test was added): no replacement key; no account key; account key shared; no restart when another account is found; account judged as read before the keys; no status check; each of the four kinds of use dropped; any received request counted as use; any value confirms; sign-ins kept; `profile_set` not repeated in the `UPDATE`; handle not freed; another line's closed handle freed; a new line each time; plain digest as value; no second read after a lost insert; no restarts; header ignored; no header on the 409.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
