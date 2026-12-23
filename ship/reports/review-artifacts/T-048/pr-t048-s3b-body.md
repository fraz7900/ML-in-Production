feat(yaarian): what carries over to the new account, and what ends with the old one (T-048 S3b)

Builds on S3a. With it, a phone that closes its account and makes a new one no longer loses blocks, and a blocked person cannot come back that way.

## What it does

All in the replacement's one transaction, `auth/replace.ts`.

- **Carried over (design 4.1):** blocks against the old account and its own blocks, in one statement, and `call_kind_restrictions` with their end times.
- **Limit:** three used accounts of a phone made within 30 days: 429 `rate_limited`, after the suspended or banned check and before the question. Lost replies do not count.
- **The old account's pending requests end as after a block by it:** sent ones `cancelled`, received ones `declined`, run-out ones `expired`, with the same events. One statement, rows locked in ID order; events go out after the commit.
- **At most two replacements of one server hold a database connection** (F-T-048-122). The others wait without one, inside the same 5 seconds. A client that hangs up stops waiting.

No new migration and no dependency. Migration 026 (T-041 S2) and the corrected contract comment are merged in.

## Choices to check

- **"Used" for a closed account** does not count `declined`: closing declines what it had received, and an account that only declined or blocked reached nobody, which is what the limit is about. For a living account declining still counts, so it is never closed without a question. No migration was needed.
- **D-356 is answered (D-367):** the user accepted (a), the copy as in design 4.1. Known limit: somebody with a second account can notice that a new account is missing from the first one's list.
- **Accounts from before migration 023** have no creation time and do not count towards the limit.
- **The sweep that lets requests run out takes no account key** and may hold rows while a closing ends requests. There is no deadlock because the sweep skips locked rows and never waits for one; the closing waits for it and then judges the row again. No tidying deletes requests.
- **A scan rule** refuses an exclusive key passed as two values outside `lockPairKeys`, also in upper case (F-T-048-124). An int built into the SQL text is not seen.

## Limits

- **Events can be dropped when very many requests end at once.** The delivery queue holds 256 jobs and each ended request makes two, so from about 128 pending requests some are dropped with the `delivery_dropped` warning, and other people's events queued in that moment can be too. Nothing wrong is stored: the database holds the ended status. Until the other person's app reads the list again (on reconnect or foreground, the M1 delivery model), it still shows the request as pending; accepting, declining or cancelling it then answers 409, and a new request to the closed account 404.
- **A ringing or running call of the closed account is not ended** until T-041 S5, and a friend who accepts gets 409 `suspended`, which a block would not give (F-T-048-123). This belongs on the list for S5.
- A block placed on a closed account afterwards does not carry over yet (S4).
- A replacement whose client hangs up while it already holds a slot still completes; if the new account is unused, the next try replaces it without a question.

## Changed existing tests

Two places in `auth/replace.test.ts` (S3a). The assertions are the same.

| Test | Before | Now | Why |
|---|---|---|---|
| "gives up after its budget while somebody else replaces…" | Calls `registerAccount(pool, input, secret, 300)` | Calls `registrar(pool, delivery, secret)(input, signal, 300)` | The function now takes the server's delivery and the client's signal |
| "replaces a never-used account without a question… five lost replies" | All five repeats type the handle as before | One of the five types it in capitals | F-T-048-126: the own handle is found in any letter case |

`lock-sites.pstatic-s5d2.test.ts` gains three cases; none is changed.

## Checks

At `fa1db22e`. The changes of this slice are `17af1403..fa1db22e` (413 lines added, 44 removed); `17af1403` is S3a `ed995c0c` plus the merges of `d5ca893a` (026) and `72674f92` (contract comment).

- Full backend suite once (`--maxWorkers=4 --testTimeout=15000 --hookTimeout=15000`): 141 files passed, 1 skipped (`webhook-stack.test.ts` needs `YAARIAN_WEBHOOK_STACK`); 1580 tests passed, 10 skipped, 0 failed.
- `npm run typecheck`, `npm run lint`, `bash scripts/check.sh`: pass.
- Tests were written first and were red before the code of each part existed.
- 24 deliberate breakages of the new code each turn `replace.test.ts` red: no copy of the blocks against the old account; none of its own; no copy of restrictions; a restriction without its end; no limit; a limit of two; of four; no 30-day window; unused accounts counted; `declined` counted for closed accounts; not counted for the living one; the limit before the status check; requests not ended; received ones cancelled; run-out ones not expired; no events; no slot needed; fifty slots; one slot; a slot not given back; the client's hang-up ignored; 5 seconds for each attempt; `status` not repeated in the closing `UPDATE`; the own handle found in one letter case only.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
