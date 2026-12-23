# T-048 S0: keeping one's account

Design, revision 3, 2026-12-23. Decided by the user: D-349 (all "a"). Accepted: D-350, D-353, D-357. Open: D-352, D-356. S1+S2 are built (`47455062`). Checked against `8b8ba26e` (main) and the app at `0b0bbcef` (S3c); of S3d (`9449668d`) only `App.tsx` and `events/`.
Server paths are under `projects/yaarian/services/backend/src/`, app paths under `projects/yaarian/apps/mobile/`.
(P-ok) = run by me on Postgres 16.16, temporary tables, rolled back. (R-ok) = run by the reviewer on the real migrations 001 to 028. Everything else is read, not run.

## 1. Recommendation
1. The server gives a sign-in **365 days** at registration and at every renewal. The app's renewal limits move from 29/31 to **364/366** days.
2. A phone may make a new account. **An account that was used is closed only by a request that names it**: the server answers 409 first, the app asks the person, and the repeated request carries the value. An account that was never used is replaced without a question.
3. The server **stores only a hash of the install id**, before point 2 is merged.
4. Accounts made one after the other on one phone form a **line**. At registration, blocks are **copied** to the new account. A block placed later on a closed account works in **one direction**: the new account cannot find or reach the blocker, and the blocker's own view does not change.
5. A closed account gets the status `closed`. All reads ask for `active`, so it disappears, just as after a block or a suspension.
6. An account without a valid sign-in is hidden from people who are not its friends, and gets no new requests.
7. The contract gains two header names and the form of their value. No request, reply or error code changes.

## 2. One year
- `auth/routes.ts:20` and `:51`: one constant, `SESSION_TTL_SECONDS = 365 days`, for both. "Last use" means the last renewal, exact to about a day of use.
- Existing sign-ins get the year at their first renewal (S3c renews at every start). No migration.
- No limit on the number of renewals; 10 a minute stays. Maximum age: section 7.
- App (`session/authController.ts:58-60`): `RENEW_BELOW_MS = 364 days`, `RENEW_ABOVE_MS = 366 days`. No other logic changes.

| App | Server | What happens |
|---|---|---|
| 29/31 | 365 days | More than 31 days left: renews at most once an hour of use. Harmless |
| 364/366 | 30 days | Fewer than 364 left: the same. Harmless |
| 364/366 | 365 days | About once a day |

- Either side may ship first. A server rolled back to 30 days shortens a sign-in at its next renewal; nobody is signed out. Do not prevent this with `GREATEST`: it would make a shorter limit impossible later.
- **What gets worse:** a copied key can lie unused for up to a year and still work (before: 30 days). After a lost phone, or a sign-out that the server did not hear of, the sign-in stays valid for as long. **A phone given away without signing out opens the account for the next person**, and each start renews it. Tell the user: "Sign out before you give the phone away."

## 3. A new account on the same phone

### 3.1 When an account is closed
**Used** means that something of it reached other people. One function `accountUsed` in `auth/replace.ts` decides it for the question and for the limit: `profile_set`, **or** it sent a friend request, **or** it accepted or declined one, **or** it filed a report. T-041 S6 adds talk requests. Messages and calls need an accepted request first, so they are covered. The indexes of 024 serve the request part.

| The phone's account | What the server does |
|---|---|
| None | Registers as today |
| Suspended or banned | 403 `suspended`, one answer for both, nothing written |
| Never used (also: the reply to a registration was lost) | Closes it, makes the new one, no question |
| Used, and the request carries no value or another one | **409 `conflict` with the header `Existing-Account: <value>`**. Nothing written |
| Used, and the request carries its value in `Close-Account` | Closes it, makes the new one |

Whether the server still holds a valid sign-in makes no difference: it cannot see that a phone lost its key.
- **The value** is `HMAC-SHA256(DISCOVERY_CURSOR_SECRET, '["close-account",1,"<account id>"]')`, in base64url, 43 characters. Not a plain digest: account ids are known to other people, and with a digest the holder of an install id could test which account the phone has. Cursors sign a list that starts with the number 1, so the two uses cannot be mixed up. It needs no column, is compared in constant time, and is never logged. If the secret changes, the person is asked once more. **A malformed value is 400 `invalid_request`**, before the database is read, like every malformed header today (`consent/v3.ts:229`); our app never sends one. A well-formed value that names another account is 409.
- **A late request** names an older account, or none, and gets 409; the account in use keeps its sign-in. One small case remains: a late request that arrives before the new account is used replaces that empty account. The person registers again and loses nothing.
- **Old app:** 409 and its old text; nothing is closed. **Old server, new app:** 409 without the header, which the app would read as "handle taken". So the server ships first.
- **A stranger with a copied install id** can also confirm, and so close the account, but never read or act as it. Whoever reads the id on the phone finds the token beside it. That is why our database must not hold the id. Logs: request bodies and headers are not logged (`logging.ts`), and the rate limiter hashes its subject.

### 3.2 Contract (slice S0, orchestrator, `packages/shared/src/auth.ts`)
Revision 1 said "no contract change"; that is no longer so. New: `EXISTING_ACCOUNT_HEADER = "Existing-Account"`, `CLOSE_ACCOUNT_HEADER = "Close-Account"`, `ExistingAccountValue` (43 characters of base64url). Precedent: `CALL_VIEW_HEADER`. `RegisterRequest`, `RegisterResponse` and all error codes stay.

### 3.3 Migration of S2, `NNN_account_lines.sql` (029 or later)
On `accounts`, in this order:
- `install_hash text`; backfill `encode(sha256(convert_to(install_id::text, 'UTF8')), 'hex')`, the same as Node's hash of the lower-case id (P-ok, R-ok); then `install_id` becomes NULL by a plain UPDATE, followed by `ANALYZE accounts` (no rewrite of the column: with an old server running it gave false 401s, F-T-048-31) and `CHECK (install_id IS NULL)`; the human runs `VACUUM accounts` once afterwards.
- **A `BEFORE INSERT` trigger**: if `install_id` is given, store its hash and set `install_id` to NULL (R-ok).
- Unique index on `install_hash` `WHERE install_hash IS NOT NULL`. Partial on purpose: changing a column of a full unique index takes the strongest row lock and stops every insert that refers to the account.
- `line_id uuid`; unique index `WHERE status <> 'closed'` (**one living account for each line**); plain index `accounts_by_line` `WHERE line_id IS NOT NULL`.
- `closed_at timestamptz`; `status` also allows `closed`; check: `closed` if and only if `closed_at` is set, and then with a `line_id` and without `install_hash` and `install_id`.
- `CREATE INDEX sessions_by_account ON sessions (account_id)`. Without it every closing and every discovery reads the whole table.
**Locks:** `accounts` first, then `sessions` (new writes wait until the commit; reads do not). Both are small. `install_id` stays empty and is dropped by a later file.
**After a rollback** the old server needs no repair: through the trigger its own INSERT refuses a known or banned phone with its ordinary 409, and stores a new phone only as a hash. So the lookup is by hash alone.
**README, before S3 is switched on:** dumps and backups from before this file still hold plain ids; the human deletes them.

### 3.4 The transaction (`auth/replace.ts`, called from `POST /v1/accounts`)
Before it: body, value, handle filter, the two existing rate limits. It runs in `change(pool, …, budgetMs)`: **5 seconds for all attempts together**, waiting for keys included. The helper sets both PostgreSQL limits before every statement and answers 503 `internal` when the time is up. (`lock_timeout` alone is not enough: it starts again for each holder it waits for, `consent/era.ts:59`.) So one replacement can hold up the others for 5 seconds at most.
**A restart** ends the transaction with ROLLBACK, which frees both keys, and begins a new one from step 1 with the time that is left; twice at most, then 503. Never inside the same transaction: it would still hold the key of the account read before.
1. Plain read of the phone's account O by hash. None: register as today. If that insert conflicts, read by hash once more: an account that appeared meanwhile (two first registrations at once) is treated as O from here on.
2. The replacement key `pg_advisory_xact_lock(0, 0)`: one replacement at a time. Account keys are `(0, lock_seq)` with `lock_seq` from 1.
3. O's account key `(0, lock_seq)`, **exclusive**. Every pair action holds it shared, so it is finished or has not begun (`db.ts:213-214` prescribes this for a change of status).
4. Read O again by hash. Changed: restart.
5. In this order: suspended or banned, 403. Three or more **used** accounts of the line made within 30 days, 429 `rate_limited`. Used and not named by the request, 409 with the value. So nobody is asked to give up an account and then refused by the limit.
6. `DELETE FROM sessions WHERE account_id = O`. The triggers of 005 close open sockets.
7. O: `closed`, `closed_at`, no hash, `line_id = COALESCE(line_id, gen_random_uuid())`. The UPDATE repeats the `status` and `profile_set` read in step 4, because saving a profile takes no key; no row: restart.
8. The handle (below), then insert N with the hash and the same `line_id`. Conflict: 409 **without** the header, and everything rolls back, so O is not closed because a handle was taken.
9. Copy the blocks (4.1). End O's pending requests **as a block by O would** (`cancelRequests`, for all people at once): sent ones become `cancelled`, received ones `declined`, held ones too, those past their time `expired`; each with the same event `friend.request.updated`. Insert N's sign-in, commit.

**Lock order:** `(0, 0)`, one account key, `sessions` rows, `accounts` rows. Tried without a deadlock against a block, a second replacement, an event being sent and a renewal (R-ok). `lock-sites.ts` gets one rule: an exclusive account key only in the new helper `lockAccountForStatus`, and `(0, 0)` only in `auth/replace.ts`.
**Handle:** a closed account keeps its handle, so no stranger can pass as the old friend. The same phone may take it again: the closed account of the line is then renamed to `closed.<account id>`, which nobody can choose and nothing shows (P-ok, R-ok).
**For the builder of S3a: who takes the shared account key** (read on main; `b006ea5a` and `d6e9ed55` have the same places on other lines, and `occupancy.ts` is only on the latter)

| Takes it | Does not, and why that is harmless here |
|---|---|
| `consent/routes.ts:32, 82, 106, 123, 150` (offer event, warm-up, confirm, call settings, ON); `consent/off.ts:22` (OFF, pair key exclusive); `consent/v3.ts:98`; `consent/notice.ts:179` (the event) | `consent/notice.ts:189` (the job: own key, reads the status; the event takes the key and checks again); `consent/era.ts` (start-up); `GET /v1/me/call-settings` |
| `calls/routes.ts:68` `lockCall` (so `:203, :210, :248, :263, :458, :488`) and `:417` (new call) | `calls/routes.ts:148` (runs out rings, skips locked rows); `calls/terminal.ts` (ended calls; checks the own status); `readCall` |
| `rooms/routes.ts:46` (token), `rooms/join-check.ts:91, 112, 209, 377`, `rooms/occupancy.ts:100` (T-041 S4d), all through `lockCall` or the key itself | `rooms/media.ts` (clean-up and provisioning: call rows only, held during LiveKit requests), `rooms/webhook.ts` (inbox row), `rooms/mint-precheck.ts` (reads; the token checks again under the key) |

I found **no place in the three folders that lacks the key and needs it**. Outside them, `PUT /v1/me/profile` has none; step 7 covers it. Two paths hold another row *before* they wait for the key: consent (the era row) and the join check (its inbox row). The replacement must therefore never touch `consent_era` or `livekit_inbox`. New places of T-041 S4c, S5 and S6 have to be added to this list.

### 3.5 The old account, as others see it
| Thing | After closing |
|---|---|
| Friend list, profile, discovery, chat | Gone, as after a block or a suspension. The rows stay in the database |
| A request that O had sent | Reads `cancelled` at once and leaves the list; answering it gives 409 |
| A request that O had received | Reads `declined` at once and leaves the sender's list; cancelling gives 409, a new request 404 |
| Practice requests; reports | T-041 S6: closing ends O's open ones in the same transaction, the other person reads `closed` / unchanged, staff find the living account by `line_id` |
| A live call of O | The phone has left it; token and join check refuse. Ending it at once: T-041 S5, before calls are switched on |

All of this is the same, in state and in events, as after a block by O. So nobody can tell a closing from a block by their own account. (A second account or a common friend shows that O is gone for everybody; that is so today.) Nobody may be told "this account was closed": a disappearance without that text would then mean "you were blocked" (D-345). A suspension leaves requests pending today; T-025's `setAccountStatus` must end them in the same way.

**Deletion.** Closing is not deletion, and no deletion exists yet. 30 days after `closed_at` (D-350) the later deletion task **empties** a closed account: profile, handle, chats, requests, settings. **As long as its line has a living account, the bare row stays (`id`, `line_id`, `closed`, `closed_at`, neutral values where a column needs one), with all blocks from and on it** (D-357). Otherwise a late block would end with the row, and the blocked person could come back after a month. The old handle is free for everybody from then on: it is personal data, and the chats in which it could deceive are gone. "Delete account" removes the whole line, rows and blocks. **Before the first tester outside our own team there is at least a way to ask for deletion and a person who does it.** What the stores' pages say about test versions:
- Apple: an app "submitted for beta distribution via TestFlight ... should comply with the App Review Guidelines" (2.2), builds for external testers are reviewed, and an app with accounts "must also offer account deletion within the app" (5.1.1(v)). Taken together: **deletion in the app before the first external TestFlight build**. No page read says so in one sentence.
- Google: internal tests "might not be subject to standard Play policy". Apps in closed and open tests must fill in the Data safety form, which contains deletion questions. **Open question for the store work:** must deletion already work in the app when a closed test starts at Google? The pages do not say.

## 4. Blocks and bans that carry over

### 4.1 At registration: copied from O to N
- `(X, O)` also as `(X, N)`: blocks that others placed (D-349). `(O, X)` also as `(N, X)`: O's own blocks. `call_kind_restrictions` (026) with their end time. (Both D-350.)
- The copies are ordinary blocks in both directions, so all statements that ask for blocks stay as they are. Each copy contains the copies before it. Two people replaced at the same moment are still blocked, thanks to the key `(0, 0)` (R-ok).

### 4.2 A block placed after closing: one direction
X may still have the closed O on an open chat. If X blocks O then, only `(X, O)` is stored; `safety/routes.ts` does not change. S is the living account of O's line. New rule, **line-blocked**: S is line-blocked towards X if there is a block, in either direction, between a closed account of S's line and X. It counts only when S is the one who acts, or would be shown something, and **only if S and X are not connected** (friends, or a pending request that both can see). What X chose earlier stays; X can block S with one tap.

| | S | X |
|---|---|---|
| Discovery, profile | Does not find X; 404 | Sees S as before |
| New friend request | S to X: 404, as after any block | X to S: 201 and `pending` as always, but **held**: S gets no event, no push, no list entry |
| Afterwards | Knows nothing of the request; an action on its id gets 404 | Can cancel it; after 14 days it reads `expired` |

**Can X learn anything?** Compare X's life with and without the late block: discovery, profile, the reply to a request, its status until it runs out, cancelling, a second request, a block or a report on S: status, body and events are the same, and the check runs for every request, so the time is the same too. Discovery before and after is equal (P-ok). One difference remains: **S never answers.** That is also what a person looks like who does not care to answer, so it proves nothing. It cannot be made smaller: the only other way is to let O reach X again.
**Can S learn anything?** S loses X from discovery, as after any block, a suspension or a sign-out.

**Compared with dropping S4:** about 250 lines less, and nothing to argue about. But somebody could harass X in a chat, close the account before X taps "Block", and write again as a new person, and that is the moment in which people block. **Keep S4.**

**How:** `friend_requests` gets `held boolean NOT NULL DEFAULT false` (own small file in S4), set when X's request is stored. `requestUpdated`, the list, the received event and push, and both checks of an action leave out the recipient of a held request, **for good, whatever its status**. In the list the filter is part of the SQL, because of its LIMIT 200. The rule is one SQL fragment next to `blocked` in `db.ts`, used in discovery, profile and request creation. README: before a rollback past S4, set pending held requests to `expired`; the older server would show held ones to S.
**For T-041:** a talk request from S to X is refused, one from X to S is held, and a live call or an open talk request between them counts as connected and goes on. **A held talk request passes the same checks and the same changes of state as any other.** Only what reaches the recipient is left out: event, push, list, answer, and any count that S could notice. So it also closes at the moment at which S starts another call. S6 adds the column `held` to `talk_requests` and the condition of section 5; S5 uses `lockAccountForStatus`, not a second helper of its own.

### 4.3 What nobody is told, and what we must not promise
- The reply to a registration is the same with and without copied blocks. No log line counts them.
- **A leak, open as D-356:** with a *copied* block, N is missing from X's discovery. Somebody with a second account who compares the lists before and after can recognise the new account of a person who blocked them, or whom they blocked. X still cannot reach N from the first account, and nobody with one account can do this.
  **Both answers to D-356 differ in one statement**, the `INSERT INTO blocks … SELECT … UNION SELECT …` of step 9. Answer (a), accept: as in 4.1. Answer (b), X still sees N but never reaches N: its second half, `(O, X)` to `(N, X)`, gets `JOIN accounts t ON t.id = target AND t.status = 'closed'`, so O's own blocks are copied only where they point at a closed account. The rule of 4.2 does the rest: N does not find X, and X's requests are held (P-ok, also after X is replaced). With (b) somebody who had blocked O can still recognise N, because that half is the user's decision D-349.
- **Bans:** a suspended or banned account keeps its hash, so the phone stays refused. The database refuses a ban on a closed account whose line lives (P-ok). Staff act on the living account, with `lockAccountForStatus`. F-T-033-207 (the app erases a suspended person's key) must be closed before anybody can be suspended.
- **Tell the user plainly:** all this works for one installed app, not for a person. On another phone, or after deleting and reinstalling on Android, no block and no ban carries over. On an iPhone passed on without a reset, the next owner may meet the old owner's blocks or ban.

## 5. Who is visible without a sign-in
Discovery and profile (`profiles.ts`) and a new request (`friends.ts`, `checkCreate`) also ask: does the other account have a sign-in that has not run out? **Discovery and profile use the same condition with the same exceptions:** friends, and the two people of a pending request. So nothing changes for them, in either place, when somebody signs out, and names in the request list stay. **Here a held request counts as pending.** Otherwise X would lose S's profile when S signs out, but not with an ordinary request, and could tell the two apart.
- **Strangers** stop seeing an account that signed out, or whose sign-in ran out: 404, the same as for unknown, blocked or closed. For a lost phone that is a year after its last use.
- **Friends** still see the name and the chat, and can write; nobody answers. If the account disappeared for friends too, a sign-out would look like a block. Their messages wait for the day on which email recovery exists.
- **Accepted:** a request that somebody sent before signing out can still be accepted; the friend then never answers. A 404 there would tell the other person that the sender signed out. Also accepted: with a second account that is not connected, a friend can see that the person is missing from discovery.
- A sign-out that the server did not hear of changes nothing until the year is over. The text says so.
- `seed.ts` gives its 32 sample profiles a sign-in whose token nobody has.

## 6. The words (new file `src/viewmodel/accountTexts.ts`)
Questions are screens of our own in `App.tsx`; they close by themselves when the state changes underneath.

| Where | Text |
|---|---|
| Registration | "Only this phone can open your account. If you sign out, delete the app or lose the phone, you may not get back in, and we can't help you with that yet." |
| 409 with a value | "This phone already has an account. If you make a new one, the old account is closed for good, with its friends and chats. This can't be undone." Buttons: "Go back", "Close it and make a new one" |
| "Sign out on this phone" | "Sign out for good?" "You can't get back into this account. Most people will no longer see your profile. Your friends, and people with an open friend request, still can. Friends can write to you, but you won't get it. Signing out doesn't delete your account. If you only want a break, just close the app, don't delete it." Buttons: "Stay signed in", "Sign out for good" |
| Storage error; the button "Sign in again" becomes "Make a new account" | "This phone can't open your account right now. Unlock or restart the phone and try again first. If you go on, you lose the account with its friends and chats." Buttons: "Try again", "Give up this account" |
| `SESSION_ENDED_TEXT` | "This phone can no longer open your account, and there is no way back into it yet. You may be able to make a new account." |
| `STORAGE_SAVING_TEXT` / `STORAGE_SAVE_TEXT` | "Saving your account on this phone…" / "You're in, but this phone couldn't save your account. If you close the app, you may lose it for good." |
| `STORAGE_CLEAR_TEXT` | "You're signed out, but this phone couldn't forget your account. It may open again next time." |
| `SIGN_OUT_UNCONFIRMED_TEXT` | "You're signed out on this phone, but our server didn't confirm it. Other people may still see your profile, for up to a year." |
| Registration: `conflict` / `rate_limited` | "That handle is taken. Please choose another one." / "Too many new accounts or tries on this phone. Wait a few minutes. If that doesn't help, it can take up to 30 days." |
| Registration: `suspended` | "You can't make a new account on this phone. If you think this is a mistake, write to <contact>." The address must exist before the first outside tester |

After "Close it" the app keeps the value for this screen, so a taken handle does not lead to the same question again.
D-351: when the event connection has failed three times in a row, the app asks for one renewal, also within the hour. Our server's 401 then ends the sign-in and shows `SESSION_ENDED_TEXT`.

## 7. Two questions for the user, before the first outside tester (D-352, from D-269; deciding is enough)
**Question 1. Should a sign-in have a maximum age, however often it is used?** Today: none. A copied key works for as long as somebody uses it.
- (a) **Recommended:** none until recovery by email exists. From then on, whoever has confirmed an email enters a code once a year. Without an email there is no maximum, and a copied key keeps working for as long as it is used.
- (b) One year for everybody, from now on. Everybody without recovery then loses the account after a year.
- (c) Never a maximum.

**Question 2. Should the secret key change at a renewal, so that a copied key and the real one cannot both go on working?** Whoever renews first keeps the account; the other one is signed out and notices. Without recovery that can be the owner.
- (a) **Recommended:** yes, together with recovery by email, which gives the owner the account back. The old key works until the phone has used the new one once.
- (b) From now on. The owner can then lose the account for good, to somebody with a copy or because something goes wrong during the change.
- (c) Never.

## 8. What the email task must take over
"Get my account back" stands before "New account"; the question of 3.1 names it; an account with a confirmed address is not closed without that offer. A closed, suspended or banned account cannot be recovered. A recovery ends all older sign-ins, otherwise T-014 Part B comes first (D-114). Whoever holds a copied key must not be able to take an account over just by confirming the first email on it. Still open there: what happens to an account that already lives on the phone, how the address is stored, and the answers of section 7. Part A closes no account with a confirmed address, because none exists yet.

## 9. Slices (tests first; lines with tests, estimated)
| # | Slice | Area | Lines | Needs |
|---|---|---|---|---|
| S0 | Two header names and the value's form | `packages/shared` CRITICAL, orchestrator | 30 | nothing |
| S1+S2 | The year; hash, trigger, lines, indexes | `auth/**` CRITICAL | built | nothing |
| S3a | Question, replacement, `accountUsed`, the own handle again, ending O's requests | `auth/**` CRITICAL | 400 | S0, S2 |
| S3b | Copies (4.1), limit of three | `auth/**` CRITICAL | 200 | S3a, and 026 on `main` |
| S4 | Line rule in one direction, held requests | `friends.ts`, `profiles.ts`; review as CRITICAL | 320 | S3b |
| S6 | Hidden without a sign-in | `profiles.ts`, `friends.ts`, `seed.ts`; review as CRITICAL | 150 | S2; after S4 (same files) |
| S5a | App: 364/366, texts, two warnings, D-351 | app | 300 | T-033 S3d; S6, or the sign-out text is untrue |
| S5b | App: the question at registration, error texts | app | 200 | S0, S3a, S5a |

All of them reach testers together; S3a without S3b would forget blocks. If S3a grows past 400 lines, ending O's requests moves to S3b. Before S3a's and S6's briefs are fixed, the builder runs the full suite once and lists every test that turns red.

**S1+S2.** Registration and renewal give 365 days; 5 days left become 365; an expired one gets 401. A phone registered before the file is found in either letter case. `main`'s own INSERT on the new tables: known phone and banned phone refused, new phone stored only as a hash. No column, log line or reply holds an install id. The checks refuse a closed account with a hash and two living accounts in a line. *May change:* `session-routes.test.ts:127-128`; `consent-migration.test.ts:46-62` (the ids are NULL now).
**S3a.** (1) Used account, no value: 409 with the value, nothing written. (2) Right value, with the old sign-in expired, ended or valid: 201, old token 401, socket closed. (3) **A late earlier registration after the new account is used: 409, its sign-in lives.** (4) Never used: 201 without a value, **with the same handle**, also after five lost replies; a stranger who wants the handle gets 409. (5) Each kind of use alone makes an account used. (6) Suspended, banned: the same 403. (7) A stranger's handle: 409 without the value, O alive. (8) Two first registrations at once with different handles: one account, no false "handle taken". (9) Renewal, sign-out, saving a profile and an event against a replacement. (10) Friend list, profile, chat, and **sent and received requests with their events: the same after a closing as after a block by O**. (11) The value differs from a plain digest of the id and appears in no log; a malformed one gets 400. (12) The key `(0, 0)` held by somebody else: 503 within 5 seconds, nothing written, and the next try succeeds. (13) O replaced between steps 1 and 4: a new transaction, no key of the old account left.
The key `(0, 0)` is the same for all suites in the shared test database: these tests watch only their own connections. *May change:* the whole test around `backend.test.ts:271`, because its later lines use the account that a second registration now replaces; and `:2077` (a never-used account is replaced, so 201 until the rate limit).
**S3b.** Copied blocks both ways over three accounts; *block first, then replacement*: N blocked; two people at once: blocked. Three accounts that each sent one request and have no profile: the fourth gets 429. Lost replies do not count.
**S4.** (1) X's discovery, profile and request replies are equal with and without the late block. (2) S does not find X, S's request gets 404. (3) **Each change of state of a held request on its own:** sent, cancelled, run out by the sweep, tidied up at the next request, ended by a block from X and by one from S, S closed. X gets the same event as with an ordinary request; S gets none and never sees the row, whatever its status, also with 200 newer requests. (4) Friends or a visible pending request: nothing changes. (5) *Replacement first, then the waiting block*: S is line-blocked. (6) S is replaced again: still line-blocked. (7) With the copy statement of D-356 (b): X sees N, N does not find X, X's request is held, also after X is replaced. *Later, for the deletion task:* late block, the closed account emptied after 30 days, S still does not find X. *For T-041 S6:* S starts a call with somebody else, and X's held talk request reads `closed` at the same moment as an ordinary one.
**S6.** Signed out, or run out: gone from discovery and profile, a new request gets 404; a friend's discovery, profile and chat, and those of a person with a pending request, are the same before and after. X's view of a signed-out S is the same with a held and with an ordinary request. *May change:* tests that insert accounts by SQL without a sign-in and then look for them.
**S5a, S5b.** The table of section 2 with a clock. No sign-out, erasing or closing without the second tap, from every screen. A 401 closes an open question, and a late tap does nothing. A 409 with a value asks; one without says "taken". The value is sent once confirmed and forgotten when the screen goes. Three failed connections lead to one renewal.

## 10. Not verified
- As code: the question, held requests, the restart, ending O's requests, the limit of 5 seconds. (P-ok) covers discovery with the line rule, the sign-in condition and both copy statements of D-356. The table of keys was made by reading, not by running. No phone was used. That an iPhone keeps the install id after the app is deleted (Expo says so, and not to rely on it).
- Store pages were read on 2026-12-23, through a tool that partly summarises: developer.apple.com/app-store/review/guidelines (2.2, 5.1.1(v)), developer.apple.com/testflight, support.google.com/googleplay/android-developer/answer/9845334, /13327111 and /10787469.
