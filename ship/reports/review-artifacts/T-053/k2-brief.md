# T-053 K2: suspend, ban, lift and preserve, as functions that leave no trace for others

Staff will decide with a command in a terminal (K3, next). This slice makes the decisions themselves, as functions with tests: no command yet, no route, nothing visible. Until they exist nobody is suspended at all (D-491), also not by SQL: a plain UPDATE leaves open requests behind, and the other person can then tell a suspension from a block (F-T-053-117, tried).

**Read:** `staff/store.ts` whole (K1); `auth/close-account.ts` and `auth/replace.ts` (how the living account of a phone is found and locked); `db.ts` (`lockAccountForStatus`), `delivery.ts` (`change`), `budget.ts`; `friends.ts` (`endRequestsOf`), `talk/end.ts`; `calls/must-end.ts` and what closes the sockets of an account that is no longer active; `auth/barred.ts`, `auth/account-status.ts`; `safety/routes.ts` (`preserveReport`); migrations 001, 029, 035, 037; `lock-sites.ts`; the contract `packages/shared/src/account-status.ts`.
**Branch:** `agent/T-053-k2-decisions`; the base is in my message. `npm run build:shared` first.

`src/staff/decide.ts`; each function is one transaction of its own (`change`), and the log line of K1 stands or falls with it:

1. **`suspend(services, staff, accountId, { reason, until })`**, `until` a time or "until lifted" (named, no default). Status, end and reason together; every open friend request and talk request of this person ends in the same transaction, both ways, as after a block. The sign-ins STAY (the app keeps its key and shows the one screen). A person who is already suspended gets the new end and reason. An end that is over, or further away than migration 035 takes, is refused before anything happens.
2. **`ban(...)`** from active or suspended: the same, without an end. **`lift(...)`** from suspended or banned: active again, end and reason empty. Nothing that ended comes back.
3. **The decision meets the living account of the same line:** staff may hold the id of an account that was closed meanwhile (a report names the old one). If the line has a living account, that one is meant, and the answer says so; if none, nothing can be done, and the answer says that. Found under the key of the account, so a replacement at the same moment is either before or after, never in between.
4. **`preserve(services, staff, reportId)`:** what `preserveReport` does, with its line, in one transaction. One function does the keeping, not two.
5. **Each answer is a fixed word** (`done`, `not_found`, `no_living_account`, `already`, `busy`, ...). A lock that is held: `busy` after at most 2 seconds, nothing stored, no event sent. An error of the database goes out as K1's fixed error only.
6. **What others see:** the same answers and events as after a block, for a friend, for somebody with an open request either way, for the person in a call. A live call and the sockets are ended by the running server within its known seconds; show that it works when the decision comes from ANOTHER process than the server (the command will be one): with a second connection pool and no shared memory. If an event needs the server's own process, stop and show me.
7. **Twice at once,** beside a friend request, a talk request, a ring, a registration that replaces the account, a block: forced orders, seen in `pg_locks`; the scan knows the file.

**Not here:** the text on the screen, lists, "report about the reader", the consent of both sides at a lift (calls are off; the era is raised before calls are switched on), an automatic end.

CRITICAL. At most about 350 lines; count BEFORE the last tests; past 400 stop with the cut (preserve goes first). No migration, no change in `packages/shared`.
The checks, the rules for commands and the way to finish are those of `k1-brief.md`; faults with proof that each has loaded. Text `data/pr-t053-k2-body.md`. Open cases: collect while reading, then stop once with options and your recommendation.
