# T-048 S3a: a phone may close its old account and make a new one

You built S1+S2. First answer in at most ten lines: what in section 3 of the design does not fit the code, how you cut the transaction into functions, and whether it stays near 400 lines; then STOP until I reply.

- Branch `agent/T-048-s3a-replace`, checked out in your folder: S1+S2 (`47455062`) plus the contract S0 (`EXISTING_ACCOUNT_HEADER`, `CLOSE_ACCOUNT_HEADER`, `ExistingAccountValue` in `packages/shared/src/auth.ts`). CRITICAL area (`auth/**`, `db.ts`).
- In the main checkout: the design `ship/reports/review-artifacts/T-048/design.md`, **revision 3**, sections 3 (all), 4.3, 9 (S3a), 10; the two checks of the design `data/reviews/t048-design-opus-r1.json` and `-r2.json` with their SQL and races in `design-opus-r1/`, `design-opus-r2/`; D-342, D-345, D-349, D-350, D-353, D-357, D-358 in `ship/decisions.md`.

## What it is for
A person whose phone lost its sign-in must be able to begin again. **The worst mistake is an account closed that its owner still wanted.** The second worst: a blocked or banned person comes back. (Blocks are copied in S3b; S3a must never reach testers without it. Say so in the README and the text.)

## Build: sections 3.1, 3.2, 3.4 and 3.5 are exact; follow them
1. `auth/replace.ts`, called from `POST /v1/accounts`: `accountUsed`, the keyed value, the order of the checks, the transaction with its nine steps **except the copy of blocks and the limit of three (S3b)**, the restart as a new transaction, five seconds for everything together, then 503.
2. The handle taken again by the same phone. O's pending requests end as a block by O would, with the same events.
3. `lockAccountForStatus` and the rule in `lock-sites.ts`: an exclusive account key only there, `(0, 0)` only in `replace.ts`.
4. The value stands in no log, no error and no reply but the one header; a malformed one is 400 before the database is read.
5. README and the comment in 029: what VACUUM really does, and D-358 (F-T-048-71, 72; the reviewer's words in `data/reviews/t048-s1-opus-r2.json`).

## Tests first (section 9, S3a, 1 to 13)
Races with `PairLockScenario`, watching only your own connections, because the key `(0, 0)` is the same for all suites. Test 3 (a late earlier registration) is the most important one: write it first. *May change:* the test around `backend.test.ts:271` and `:2077`; before you start, run the full suite once on a first version (**ask me**) and list every other test that turns red.

## Limits
- About 400 lines with tests is the aim. If it grows clearly beyond, the ending of the requests moves to S3b: tell me first.
- Not in this slice: copying blocks, the limit of three, held requests, hiding accounts, the app, `packages/shared/**` (S0 is mine; if it does not fit, stop and tell me), new migrations.
- Checks as in S1. WIP commits stay local; push once, when all is green; no pull request; text into `data/pr-t048-s3a-body.md`. Commands as in D-331. A blocked git command: report the code and WAIT. No `git fetch`, no install, no `shipctl report`.

Finish with a short message: head, lines, what each test proves, results, open points.
