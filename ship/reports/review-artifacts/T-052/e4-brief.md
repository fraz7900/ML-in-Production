# T-052 E4 (server): `DELETE /v1/account`

A person can delete the account in the app from the first day of the outside test (D-505, D-506). The contract is made: `packages/shared/src/deletion.ts` (commit `7e1bdb97`), with one word each in `access.ts` and `account-status.ts`. **Read every sentence: it is the promise.** The app's half is built beside this.

**Read:** the contract; `auth/close-account.ts` (header table: the row of the deletion) and its tests; `auth/routes.ts`, `auth/barred.ts`, `auth/session-lookup.ts`, `auth/account-status.ts` (how a suspended person is let through); `auth/replace.ts`; `staff/decide.ts` (what others see, the same promise); `client-version.ts` when it is on your base (the list of routes for an app that is too old); `lock-sites.ts`; migrations 001, 005, 029, 035 to 037; the README's list of settings.
**Branch:** `agent/T-052-e4-delete-account`; the base is in my message, then a plain merge of `7e1bdb97`. `npm run build:shared` first.

1. **Migration `038_account_erasures.sql`:** one row for each deleted account: account id (key), `asked_at`, `due_at`, and the hash of the sign-in that asked, with the time until which it is kept (24 hours). No name, no phone, no reason. Nothing is erased in this slice: the job (E6) reads this table later. The migration's comment says that until E6 runs, `due_at` is a promise that somebody must keep.
2. **The route,** in one transaction of 5 seconds in all, else 503 and nothing stored or sent:
   - The account's key first, then everything is read again under it.
   - **Active:** `closeAccount` with `heldCall: "wait"`, no `(0,0)`. The function gets what the deletion needs beside `mark` and `erase` (the row of 1), as its table says.
   - **Suspended or banned:** every sign-in ends, open requests and a live call end; the status, its end, its reason and the phone's fingerprint STAY, so the phone stays refused; the row of 1 is written. To the others nothing changes.
   - The answer is `{ eraseBy }`, 30 days after the tap (one named constant; the app shows what we say).
3. **Asked again after a lost answer:** the same sign-in gets the same 200 with the same `eraseBy` for 24 hours. It opens nothing else: every other route answers 401. A sign-in of another phone of the same person, a sign-in that ended before, an unknown one: 401. Two at the same moment: both get the 200, one act.
4. **Everybody else sees what they see after a block,** by what and by when: friends, open requests of both kinds and directions, the person in a ringing or running call, a stranger who had seen the profile. The comparing test of K2 (`staff/decide.test.ts`, "looks to the other person as a block does") gets this case, or its helper is shared.
5. **A new account on the same phone** afterwards is a first registration: a code is needed where codes are needed, no question about an old account, the deleted one's handle stays taken for now. A phone whose account was suspended and deleted stays refused. A test for each.
6. **Reports** by or about this person stay as they are, with their times; staff can still suspend nobody through this id (`no_living_account`), and the answer is as K2 says.
7. **An app that is too old may delete** (the list of H12a, when both are on one base; else a note for the join). A rate limit of its own: ten tries an hour for one account; the repeat after a lost answer counts, but never turns a deletion that happened into a 429.
8. **Logs:** nothing says that somebody deleted an account beyond the route's ordinary line; no hash, no id.
9. **Locks:** the order of the closing; beside a registration, a block, a request, a ring, an accept, a staff decision, the must-end loop, another deletion: forced orders, seen in `pg_locks`. The scan knows the file.

CRITICAL (`auth/**`). At most about 380 lines; count BEFORE the last tests; past 420 stop with the cut (point 2's suspended half with its tests is a slice of its own then). No change in `packages/shared`.
Checks: your tests, `auth/**`, `staff/**`, migrations, talk, friends, calls closing, the lock scans, typecheck, lint, `check.sh`, `test:e2e` once; the full backend suite once at the end when no other full suite runs (`pgrep -af "maxWorkers=3"`): `npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`. The rules for commands and the way to finish are those of `T-053/k2c-brief.md`; one deliberate fault for each promise, with proof that each has loaded. Text `data/pr-t052-e4-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
