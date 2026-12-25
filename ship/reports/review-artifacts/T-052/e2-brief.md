# T-052 E2 (also T-050 S4b): one function closes an account

Today an account is closed in one place only, inside the registration that replaces it (`services/backend/src/auth/replace.ts`, T-048). Four more callers will need exactly the same: a recovery by email, a deletion, a staff command, and the loop that ends a suspension. This slice takes the closing out as ONE function. **It changes no behaviour:** every answer, event, lock and stored row of today stays as it is.

**Read:** `auth/replace.ts` and its tests whole; `db.ts` (`lockAccountForStatus`, `lockPairKeys`), `lock-sites.ts` and the scan; `talk/end.ts`, `friends.ts` (ending open requests), `calls/end.ts` and `calls/must-end.ts`; migrations 001, 005, 029, 035; `ship/reports/review-artifacts/T-048/design.md` (closing).

**Your folder** is in my message. **Branch:** `agent/T-052-e2-one-closing` from `4ff6e61c`. `npm run build:shared` first.

1. **`auth/close-account.ts`: `closeAccount(db, …)`**, called inside the caller's transaction, with the keys already held by the caller. It does, in this order, what the replacement does today: status `closed` and `closed_at`, the end of the sign-ins, the phone's fingerprint out of the row, open friend requests, open talk requests, the live call; and what 035 demands (`suspended_until`, `status_reason` empty).
2. **The five callers differ in four things. The function takes them as named parameters without defaults,** so that nobody can forget one; only the first row is used in this slice, the others are for later slices and are tested at the function:

   | Caller | Key `(0,0)` | Live call whose row is held | Mark of the left phone | Contents to be erased |
   |---|---|---|---|---|
   | Registration that replaces (today) | held by the caller | skipped, as today | none | as today (nothing) |
   | Recovery, for the account on this phone | held by the caller | skipped | none | later slice |
   | Deletion by the person | not held | may wait up to 5 s, then 503 and nothing stored | written | later slice |
   | Staff command | not held | may wait up to 5 s | none | later slice |
   | Loop at the end of a suspension of a deleted person | not held | skipped | written | later slice |

   There is no table for marks and no erasing yet: the parameter for the mark accepts only "none" in this slice and refuses anything else at compile time; say so in one comment. Do not build ahead.
3. **The line:** an account that is closed must have a line (migration 029, `accounts_closed_check`); a first account has none yet: `COALESCE(line_id, gen_random_uuid())` in the same statement. For the replacement nothing changes.
4. **Locks:** the order `(0,0)` if at all, account keys ascending by `lock_seq`, account rows, friend requests, talk requests, call. The lock scan knows the new file.
5. **Tests:** every present test of the replacement unchanged and green; the function alone for each row of the table: one act, the same rows and events as today; a held call row (skipped; waited for and rolled back whole); an account without a line; a suspended one with an end and a reason; two closings of the same account; the closing beside a friend request, a block and a ring in forced orders (seen in `pg_locks`). One deliberate fault for each promise.

CRITICAL (`auth/**`). At most about 350 lines; count BEFORE the last tests; past 400 stop with the cut. No change in `packages/shared`, no migration. If the code cannot carry one of the rows of the table, stop and show me.
Checks: `auth/**`, `talk/**`, the lock scans, typecheck, lint, `check.sh`, `test:e2e` once; the full backend suite once at the end when no other runs (`pgrep -af "maxWorkers=3"`): `npm test -w @yaarian/backend -- --maxWorkers=3 --testTimeout=15000 --hookTimeout=15000`. Deliberate faults with `--fsModuleCache=false` and an own plugin name each.
Commands: files with your write or edit tool; no heredoc, no `sed`, no `awk`, no variable in a redirect, no `rm`/`mv`, tools only from `node_modules/.bin`, never `npx`; short single steps. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean` (dry run first); files of others in `data/` stay. No fetch, no install, no container, no pull request. Commit and push every step (ordinary push; commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`). Nobody pushes to `main`, force-pushes or deletes a branch. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal details.
Text `data/pr-t052-e2-body.md` (what this brings for users: nothing; what changes; tests and faults; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`). Open cases: collect while reading, then stop once with options and your recommendation.
Finish with: head, lines, each point with its test, results, what you are not sure of.
