# T-048 S0: keeping one's account

Design, 2026-12-23. Decided by the user: D-349 (D-341-1 to -4, all "a"). Checked against `8b8ba26e` (main) and the app at `0b0bbcef` (S3c); of S3d (`9449668d`) I read only `App.tsx`.
Server paths are under `projects/yaarian/services/backend/src/`, app paths under `projects/yaarian/apps/mobile/`.
(P-ok) = I ran the SQL on the project's Postgres 16.16, on temporary tables, in one rolled-back transaction. Everything else is read, not run.

## 1. Recommendation
1. The server gives a sign-in **365 days** at registration and at every renewal. The app's two renewal limits move from 29/31 to **364/366** days. Either side may ship first.
2. A registration from a phone that already has an account **closes that account and makes a new one, in one transaction**, also when the server still holds a valid sign-in for it.
3. That makes the install id as powerful as a token. So the server **stores only its hash**, as it does for tokens, before point 2 is merged.
4. Accounts made one after the other on one phone form a **line**. At registration, blocks are **copied** to the new account. A block placed later on a closed account goes to the living one too.
5. A closed account has the new status `closed`. Every read today asks for `status = 'active'`, so it disappears everywhere without further changes, and looks the same as a block or a suspension.
6. Five pull requests: four on the server (all critical), one in the app. No change to `packages/shared`. No question to the user.

## 2. One year
- `auth/routes.ts:20` and `:51` hold the 30 days twice: one constant, `SESSION_TTL_SECONDS = 365 days`, for both.
- **"Last use" means the last renewal**, so it is exact to about a day of use.
- **Existing sign-ins** get the year at their first renewal; S3c renews at every start. No migration: a sign-in that is never used again should still end at its old date.
- **No limit on the number of renewals, no maximum age** (D-267, D-269: decided with email). The limit of 10 a minute stays. The email task can judge the age by `accounts.created_at`, because an account has one sign-in today. So no new column now.
- **The app** (`session/authController.ts:58-60`): `RENEW_BELOW_MS = 364 days`, `RENEW_ABOVE_MS = 366 days`. No other logic changes.

| App | Server | What happens |
|---|---|---|
| 29/31 | 30 days (today) | About once a day |
| 29/31 | 365 days | More than 31 days left: renews at most once an hour of use. Harmless |
| 364/366 | 30 days | Fewer than 364 left: the same, once an hour. Harmless |
| 364/366 | 365 days | About once a day |

- App without renewal (main today): new accounts get a year from registration, old ones keep their 30 days. Server rolled back to 30 days: a renewal then *shortens* a sign-in to 30 days. Nobody is signed out by it. Do not "protect" this with `GREATEST`: it would make a shorter limit impossible later.
- **What gets worse:** after a sign-out that the server did not hear of, or a lost phone, the sign-in stays valid there for up to a year instead of 30 days. Nobody can end it before email recovery exists, except by registering again on that same phone.

## 3. A new account on the same phone

### 3.1 What "no valid sign-in left" means
| Case | What the server sees | What it does |
|---|---|---|
| Ran out, or signed out and confirmed | No valid row in `sessions` | Closes the old account, makes the new one |
| Erased on the phone: "Sign in again", sign-out without network | **A valid row** | **The same**, and deletes that row |
| Reply to a registration lost on the way (D-342) | An account seconds old, with a valid row | The same; the same handle works again (3.4) |
| Account suspended or banned | `status` | Refuses: 403 `suspended`, one answer for both |

**Why the second case is not refused:** refusing would bring the dead end back, now for a year instead of 30 days. The server cannot see that the phone lost its key, but the request itself says so: the app registers only while signed out (`authController.ts:352`), and the install id never leaves this phone's secure storage except for registration.

**A stranger with a copied install id** can close the account and get an empty one. They cannot read the old account or act as it. The owner loses it for good until email exists.
- From the phone's storage: whoever reads the id there reads the token beside it, which is worse. Nothing new.
- From our database or a backup: today `accounts.install_id` is readable, while tokens are hashed. **This is new and must be closed first** (slice 2).
- From logs: request bodies are never logged (`logging.ts`), and the rate limiter hashes its subject (`limits.ts`). Keep both; test 5 of slice 2.

### 3.2 Migration `NNN_account_lines.sql` (029 or later; the orchestrator gives the number)
`accounts` gets three nullable columns, and the file does, in this order:
- `install_hash text`: SHA-256, in hex, of the lower-case install id. Backfill `encode(sha256(convert_to(install_id::text, 'UTF8')), 'hex')`, the same value as Node's (P-ok), then set `install_id` to NULL.
- Unique index on `install_hash` **`WHERE install_hash IS NOT NULL`**. It must be partial: PostgreSQL takes the strongest row lock when an UPDATE changes a column of a full unique index, and that lock stops every insert that refers to the account.
- `line_id uuid`, NULL for an account that never replaced another. Unique index on `line_id` `WHERE status <> 'closed'`: **a line has at most one living account**.
- `closed_at timestamptz`.
- `status` also allows `closed`. New check: `closed` if and only if `closed_at` is set, and a closed account has a `line_id`, no `install_hash` and no `install_id`.

**Locks:** `ALTER TABLE accounts` stops all reads and writes of `accounts` until the file commits; it touches no other table, and the table is small. `install_id` stays, empty, and is dropped by a later file. `Account["status"]` in `db.ts` gets `closed`.
**Old server on the new tables** (only after a rollback): it runs, and closed accounts stay hidden. But it writes plain install ids and does not know the hashes, so **it lets the phone of a banned account register**. The new server therefore looks up `install_hash = $1 OR install_id = $2`, and replaces a plain id with its hash whenever it closes that account. The README says: after such a rollback, run the backfill again.

### 3.3 The transaction (`auth/replace.ts`, called from `POST /v1/accounts`)
Order of checks before it: body, handle filter, the two existing rate limits. Then:
1. Plain read of the phone's account O. None: register as today.
2. Take the **replacement key** `pg_advisory_xact_lock(0, 0)`: one replacement at a time on the whole server. It is free, because account keys are `(0, lock_seq)` and `lock_seq` starts at 1.
3. Take O's account key **exclusive**: `(0, lock_seq)`. Every pair action (block, request, message, call, report) holds it shared, so it is finished before this point or starts after the commit. This is the form that `db.ts:213-214` already prescribes for a change of status.
4. Read O again by the phone's hash. Changed: roll back and start again, twice at most, then 503. Suspended or banned: 403 `suspended`.
5. Limit: three or more accounts of the line with `profile_set` and `created_at` within 30 days: 429 `rate_limited`. Accounts without a profile do not count, so that lost replies never lock a person out; five attempts a minute still bound them.
6. `DELETE FROM sessions WHERE account_id = O`. The triggers of 005 close open sockets.
7. O: `status = 'closed'`, `closed_at`, `install_hash` and `install_id` NULL, `line_id = COALESCE(line_id, gen_random_uuid())`.
8. Handle (3.4), then insert N with the hash and the same `line_id`. Conflict: 409 and **the whole transaction rolls back, so O is not closed because a handle was taken**.
9. Copy (section 4), cancel O's outgoing requests (3.5), insert N's sign-in, commit.

Lock order: `(0, 0)`, then one account key exclusive, then `sessions` rows, then `accounts` rows. The renewal and the sign-out take only a `sessions` row; the event sender takes keys before the row. So I see no circle; test 9 of slice 3 tries it.
`lock-sites.ts` gets one rule: an exclusive account key only in the new helper `lockAccountForStatus`, and `(0, 0)` only in `auth/replace.ts`.

### 3.4 The handle
- A closed account keeps its handle, so **no stranger can take it** and pass as the old friend.
- The same phone may take it again: if a closed account of the line has the wanted handle, that account is renamed to `closed.<account id>` in the same transaction. No chosen handle can look like that (a dot is not allowed), and nothing shows it (P-ok).

### 3.5 The old account, as others see it
| Thing | After closing |
|---|---|
| Friend list, profile, discovery | Gone, because they ask for `active`. Same as after a block or a suspension |
| Chat | 404, as after a block (`friends.ts:90`). The rows stay in the database |
| Requests O had sent | `cancelled`, without an event; the other phone sees it at its next read |
| Requests O had received | Stay pending and run out after 14 days, as if nobody had answered |
| Practice requests (T-041) | Untouched: they run out, and the rule function already refuses an inactive person |
| Reports by or about O | Unchanged, with their own retention. Staff can find the living account through `line_id` |
| A live call of O | The phone has already left it. The token and the join check refuse at once |

**The app must not tell friends "this account was closed":** a disappearance without that text would then mean "you were blocked" (D-345).

**Data.** Closing is not deletion. `closed_at` starts the clock; the deletion task (`docs/store-readiness.md`) must remove closed accounts. My proposal for it: 30 days after closing, as for reports; and "Delete account" removes the person's **whole line**.

## 4. Blocks and bans that carry over
**Copied from O to N in step 9:**
- `(X, O)` becomes also `(X, N)`: blocks that others placed. This is the user's decision.
- `(O, X)` becomes also `(N, X)`: O's own blocks. This goes beyond the user's words, on the protecting side: otherwise the person whom O blocked could reach N.
- `call_kind_restrictions` of O (026): copied with their end time, for the same reason as bans. Staff will write them; nothing does today.

**Why copy, not look up through the line:** main asks for blocks in at least eight statements in six files, and T-041 adds more. With copied rows all of them stay right without a change; with a lookup, one forgotten place is a hole.

**A line of several accounts:** each copy contains the copies before it, so N3 has the blocks of N1 and N2. **Two people replacing at the same moment:** without the replacement key, X's new account and O's new account could miss each other. With it, the second one sees the first.

**A block placed after closing.** X may still have O on an old screen. In `safety/routes.ts`:
1. O is closed: find the living account S of its line. None, or S is X: only today's block on O.
2. First transaction, pair keys for (X, S): insert `(X, S)`, **unless X and S are friends or have a pending request**. In that case a sudden disappearance would tell X that S is the same person; X chose S freely and can block S with one tap.
3. Second transaction: today's block on O. Under its keys, read again whether O is closed and who lives; if that changed, repeat from 1, three times at most, then 503.
The fast path for "already blocked" is not taken for a closed O, so a retry after a failure completes both. Only O is named in `block.applied`.

**Who learns what:** nobody anything. The reply to a registration has the same shape with and without carried blocks, and no log line counts them. N does not meet X in discovery, and gets the same 404 as for an unknown account. The time of the reply grows a little with the number of blocks; I judge that not usable.

**Bans.** A suspended or banned account keeps its phone's hash, so the phone stays refused. A closed account cannot be banned while its line lives: the database refuses it (P-ok). **Staff must act on the living account of the line** (rule for the staff tool, together with T-025's `setAccountStatus`, which must use `lockAccountForStatus`).
F-T-033-207 remains: a suspended person is told 401 and the app erases the key. After the suspension the phone could only make a new account. Close it before anybody can be suspended.

**What we must not promise. Please tell the user plainly:** this works for one installed app, not for a person. On another phone, or after deleting and reinstalling the app on Android, the install id is new. Then no block and no ban carries over. Also, on a phone passed on without a factory reset (iPhone), the new owner may meet the old owner's blocks or ban.

## 5. The words (one new file, `src/viewmodel/accountTexts.ts`; email will change them)
Every way to sign out goes through `App.tsx`, so one question there covers all screens. It is a screen of our own, not a system alert.

| Where | Text |
|---|---|
| Registration, above "Continue" | "Your account lives only on this phone. If you sign out, lose the phone or delete the app, there is no way back into it yet, and we can't bring it back either." |
| The same place, second line | "If you already had an account on this phone, making a new one closes the old one for good." |
| "Sign out on this phone" | Title: "Sign out for good?" Text: "There is no way back into this account yet. You will lose your friends and your chats, and your friends won't be told. If you only want a break, just close the app." Buttons: "Stay signed in", "Sign out for good" |
| "Sign in again" | Title: "Give up this account?" Text: "This phone can't read your sign-in right now. Unlock or restart the phone and try again first. If you go on, you can only make a new account. Your old friends and chats will be lost." Buttons: "Try again", "Give up this account" |
| `SESSION_ENDED_TEXT` | "Your sign-in is no longer valid, and there is no way back into that account yet. You can make a new account on this phone." |
| Registration, `conflict` | "That handle is taken. Please choose another one." |
| Registration, `suspended` | "You can't make a new account on this phone." |
| Registration, `rate_limited` | "Too many new accounts or tries on this phone. Please try again later." |

- The question closes by itself when the state changes underneath it (a 401, a restored sign-in). `signOut` and `startOver` already do nothing in a wrong state.
- `suspended` exists in the contract and in the app's error list, so no contract change. Only registration maps it to this text.

## 6. Part B: what email recovery needs, and what stays open
**Ready after Part A:** one living account for each line; the phone's hash can move from one account to another; sign-ins of an account can all be ended by one statement.
**Rules that follow from the decisions:** a closed account cannot be recovered; a suspended or banned one cannot either. Part A never closes an account with a confirmed address, because nothing writes one before the email task.
**For the email task:**
- **"Get my account back" must stand before "New account"** on the registration screen, and an account with a confirmed address must not be closed by a registration without a clear question. Otherwise Part A's rule destroys what email could save.
- What happens to an account that already lives on the phone on which another one is recovered.
- A recovery ends all older sign-ins. Otherwise T-014 Part B is needed first (D-114).
- The changing key and the maximum age (D-269); a "suspended" answer (F-T-033-207); how the address is stored; the new texts of section 5.

## 7. Slices (tests first; sizes with tests, estimated)
| # | Slice | Area | Lines | Needs |
|---|---|---|---|---|
| S1 | The year: one constant, README | `auth/**` CRITICAL | 60 | nothing |
| S2 | Migration, install id only as a hash | `auth/**`, migration CRITICAL | 200 | nothing (the loader allows gaps in the numbers) |
| S3 | Replacement: `auth/replace.ts`, key helper, copy, limit, lock rule | `auth/**`, `db.ts` CRITICAL | 400 | S2, and 026 on `main` |
| S4 | A block on a closed account | `safety/**` CRITICAL | 200 | S3 |
| S5 | App: 364/366, texts, the two questions | app, not critical | 300 | S3d; ships to testers only with S3 |

If S3 grows past 400: the limit (step 5) and the handle (3.4) become S3b. S3 and S4 go to testers together. S1 and S2 can start now, one after the other (same file).

**S1.** (1) Registration and renewal both give 365 days, within a second. (2) A sign-in with 5 days left gets 365. (3) An expired one still gets 401. The 30-day expectation in `session-routes.test.ts:127-128` changes by D-349.

**S2.** (1) Backfill: a phone registered before the file is found after it, in either letter case. (2) After a registration no column of the database contains the install id. (3) A row written by an old server (plain id) is found. (4) The checks refuse a closed account with a hash, and two living accounts in one line. (5) No log line or reply contains the id or its hash.

**S3.** (1) After expiry, after sign-out, and with a sign-in still valid: 201, the old token gets 401, its socket closes. (2) Suspended and banned: the same 403, nothing written. (3) Handle taken by a stranger: 409, and **O is still alive with its sign-in**. (4) Same handle again: 201; a stranger who wants O's handle: 409. (5) Blocks both ways, over three accounts; X and N find nothing of each other in discovery, profile, request. (6) The fourth used account in 30 days: 429; five lost replies in a row do not count. (7) Race: a block on O while the replacement waits, both orders: N is blocked. (8) Race: X and O replaced at once: the new accounts are blocked. (9) Race with renewal, sign-out and an event being sent: no deadlock, no usable old sign-in. (10) Friend list, profile and chat answer a friend after closing exactly as after a block.
`backend.test.ts:271` and `:2077` expect 409 for a second registration. That was the dead end; they change by D-349, and the brief must allow exactly these two.

**S4.** (1) X blocks closed O: X and S are blocked both ways of asking. (2) X and S are friends, or a request is pending: S stays, O is blocked. (3) A failure between the two transactions, then a retry: both rows exist. (4) O is replaced between the two steps: the newest account is blocked. (5) S blocks its own closed account: no row for S itself, no error.

**S5.** (1) The four rows of the table in section 2, with a clock. (2) No sign-out and no erase without the second tap, from each of the three screens and the storage error. (3) A 401 while the question is open closes it, and a late tap does nothing. (4) Each error code gives its text at registration, and the old texts elsewhere.

## 8. Dangers, and what catches them
| Danger | Caught by |
|---|---|
| A registration destroys a living account by mistake | S3 (3); the app registers only when signed out; the second line at registration (section 5) |
| The install id leaks from the database | S2 (2), (5) |
| A blocked person comes back on the same phone | S3 (5), (7), (8), S4 |
| Somebody learns of a block, or that two accounts are one person | S3 (10), S4 (2) |
| Endless new accounts from one phone | S3 (6). From new installs: only the global limit of 120 a minute |
| The replacement key makes others wait | Only replacements use it. One can wait for a slow action of O, 12 s at most (`db.ts:16`) |
| Audio goes on after closing | Calls are off. Before they are switched on: T-041 S5 must end the calls of a closed account as it does for a suspended one |

## 9. Not verified
- No race was run, and no phone was used. (P-ok) covers only: the backfill, the indexes and checks, closing, the handle, the copy, the refused ban, and that the key `(0, 0)` is accepted.
- That every action between two accounts holds the shared account key: I read block, request, report, chat and the friendship check, not all of `consent/` and `calls/`. The builder of S3 must list them. The static check in `lock-sites.ts` was read, not run.
- That an iPhone keeps the install id after the app is deleted (Expo says so, and not to rely on it). Three accounts in 30 days, and 30 days until deletion, are my proposals, not measurements.
- **Known and not solved:** an account whose phone is lost stays visible to friends and in discovery, and people can write to it without an answer. That is so today; it deserves its own item.
