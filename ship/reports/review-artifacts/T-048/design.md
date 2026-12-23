# T-048 S0: keeping one's account

Design, revision 2, 2026-12-23. Decided by the user: D-349 (all "a"). Accepted: D-350. Checked against `8b8ba26e` (main) and the app at `0b0bbcef` (S3c); of S3d (`9449668d`) only `App.tsx` and `events/`.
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
- **The value** is `HMAC-SHA256(DISCOVERY_CURSOR_SECRET, '["close-account",1,"<account id>"]')`, in base64url, 43 characters. Not a plain digest: account ids are known to other people, and with a digest the holder of an install id could test which account the phone has. Cursors sign a list that starts with the number 1, so the two uses cannot be mixed up. It needs no column, is compared in constant time, and is never logged. If the secret changes, the person is asked once more.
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
Before it: body, handle filter, the two existing rate limits.
1. Plain read of the phone's account O by hash. None: register as today. If that insert conflicts, read by hash once more: an account that appeared meanwhile (two first registrations at once) is treated as O from here on.
2. The replacement key `pg_advisory_xact_lock(0, 0)`: one replacement at a time. Account keys are `(0, lock_seq)` with `lock_seq` from 1.
3. O's account key `(0, lock_seq)`, **exclusive**. Every pair action holds it shared, so it is finished or has not begun (`db.ts:213-214` prescribes this for a change of status).
4. Read O again by hash. Changed: roll back and restart, twice at most, then 503.
5. In this order: suspended or banned, 403. Three or more **used** accounts of the line made within 30 days, 429 `rate_limited`. Used and not named by the request, 409 with the value. So nobody is asked to give up an account and then refused by the limit.
6. `DELETE FROM sessions WHERE account_id = O`. The triggers of 005 close open sockets.
7. O: `closed`, `closed_at`, no hash, `line_id = COALESCE(line_id, gen_random_uuid())`. The UPDATE repeats the `status` and `profile_set` read in step 4, because saving a profile takes no key; no row: restart.
8. The handle (below), then insert N with the hash and the same `line_id`. Conflict: 409 **without** the header, and everything rolls back, so O is not closed because a handle was taken.
9. Copy (4.1), set O's pending outgoing requests to `cancelled`, insert N's sign-in, commit.

**Lock order:** `(0, 0)`, one account key, `sessions` rows, `accounts` rows. Tried without a deadlock against a block, a second replacement, an event being sent and a renewal (R-ok). `lock-sites.ts` gets one rule: an exclusive account key only in the new helper `lockAccountForStatus`, and `(0, 0)` only in `auth/replace.ts`.
**Handle:** a closed account keeps its handle, so no stranger can pass as the old friend. The same phone may take it again: the closed account of the line is then renamed to `closed.<account id>`, which nobody can choose and nothing shows (P-ok, R-ok).

### 3.5 The old account, as others see it
| Thing | After closing |
|---|---|
| Friend list, profile, discovery, chat | Gone, as after a block or a suspension. The rows stay in the database |
| Requests O had sent / received | `cancelled`, seen at the next read / stay pending and run out after 14 days |
| Practice requests; reports | Run out; an inactive person is refused already / unchanged, staff find the living account by `line_id` |
| A live call of O | The phone has left it; token and join check refuse. Ending it at once: T-041 S5, before calls are switched on |

Friends must not be told "this account was closed": a disappearance without that text would then mean "you were blocked" (D-345).

**Deletion.** Closing is not deletion, and no deletion exists yet. The later deletion task removes closed accounts 30 days after `closed_at` (D-350), and "Delete account" removes the whole line. **Before the first tester outside our own team there is at least a way to ask for deletion and a person who does it.** What the stores' pages say about test versions:
- Apple: an app "submitted for beta distribution via TestFlight ... should comply with the App Review Guidelines" (2.2), builds for external testers are reviewed, and an app with accounts "must also offer account deletion within the app" (5.1.1(v)). Taken together: **deletion in the app before the first external TestFlight build**. No page read says so in one sentence.
- Google: internal tests "might not be subject to standard Play policy". Apps in closed and open tests must fill in the Data safety form, which contains deletion questions.
- **Open question for the store work:** must deletion already work in the app when a closed test starts at Google? The pages do not say.

## 4. Blocks and bans that carry over

### 4.1 At registration: copied from O to N
- `(X, O)` also as `(X, N)`: blocks that others placed (D-349). `(O, X)` also as `(N, X)`: O's own blocks. `call_kind_restrictions` (026) with their end time. (Both D-350.)
- The copies are ordinary blocks in both directions, so all statements that ask for blocks stay as they are. Each copy contains the copies before it. Two people replaced at the same moment are still blocked, thanks to the key `(0, 0)` (R-ok).

### 4.2 A block placed after closing: one direction
X may still have the closed O on an open chat. If X blocks O then, only `(X, O)` is stored; `safety/routes.ts` does not change. S is the living account of O's line. New rule, **line-blocked**: S is line-blocked by X if X has blocked a closed account of S's line. It counts only when S is the one who acts, or would be shown something, and **only if S and X are not connected** (friends, or a pending request that both can see). What X chose earlier stays; X can block S with one tap.

| | S | X |
|---|---|---|
| Discovery, profile | Does not find X; 404 | Sees S as before |
| New friend request | S to X: 404, as after any block | X to S: 201 and `pending` as always, but **held**: S gets no event, no push, no list entry |
| Afterwards | Knows nothing of the request; an action on its id gets 404 | Can cancel it; after 14 days it reads `expired` |

**Can X learn anything?** Compare X's life with and without the late block: discovery, profile, the reply to a request, its status until it runs out, cancelling, a second request, a block or a report on S: status, body and events are the same, and the check runs for every request, so the time is the same too. Discovery before and after is equal (P-ok). One difference remains: **S never answers.** That is also what a person looks like who does not care to answer, so it proves nothing. It cannot be made smaller: the only other way is to let O reach X again.
**Can S learn anything?** S loses X from discovery, as after any block, a suspension or a sign-out.

**Compared with dropping S4:** about 250 lines less, and nothing to argue about. But somebody could harass X in a chat, close the account before X taps "Block", and write again as a new person, and that is the moment in which people block. **Keep S4.**

**How:** `friend_requests` gets `held boolean NOT NULL DEFAULT false` (own small file in S4), set when X's request is stored. `requestUpdated`, the list, the received event and push, and both checks of an action leave out the recipient of a held request. The rule is one SQL fragment next to `blocked` in `db.ts`, used in discovery, profile and request creation. For T-041 S5 and S6: a talk request from X to S is held in the same way, one from S to X is refused, and a live call or an open talk request between them counts as connected and goes on.

### 4.3 What nobody is told, and what we must not promise
- The reply to a registration is the same with and without copied blocks. No log line counts them.
- **A leak that stays:** with a *copied* block, N is missing from X's discovery. Somebody with a second account on another phone can compare the two lists. They see the people who blocked them and, among these, the new accounts of people they had blocked, without knowing which is which. One-direction blocks for copies too would close this, but would show the blocked person to X again, against the user's decision.
- **Bans:** a suspended or banned account keeps its hash, so the phone stays refused. The database refuses a ban on a closed account whose line lives (P-ok). Staff act on the living account, with `lockAccountForStatus`. F-T-033-207 (the app erases a suspended person's key) must be closed before anybody can be suspended.
- **Tell the user plainly:** all this works for one installed app, not for a person. On another phone, or after deleting and reinstalling on Android, no block and no ban carries over. On an iPhone passed on without a reset, the next owner may meet the old owner's blocks or ban.

## 5. Who is visible without a sign-in
Discovery and profile (`profiles.ts`) and a new request (`friends.ts`, `checkCreate`) also ask: does the other account have a sign-in that has not run out? For the profile, friends and the two people of a pending request are excepted, so names in the request list stay. **Here a held request counts as pending.** Otherwise X would lose S's profile when S signs out, but not with an ordinary request, and could tell the two apart.
- **Strangers** stop seeing an account that signed out, or whose sign-in ran out: 404, the same as for unknown, blocked or closed. For a lost phone that is a year after its last use.
- **Friends** still see the name and the chat, and can write; nobody answers. If the account disappeared for friends too, a sign-out would look like a block. Their messages wait for the day on which email recovery exists.
- A sign-out that the server did not hear of changes nothing until the year is over. The text says so.
- `seed.ts` gives its 32 sample profiles a sign-in whose token nobody has.

## 6. The words (new file `src/viewmodel/accountTexts.ts`)
Questions are screens of our own in `App.tsx`; they close by themselves when the state changes underneath.

| Where | Text |
|---|---|
| Registration | "Only this phone can open your account. If you sign out or lose the phone, you can't get back in, and we can't help you with that yet." |
| 409 with a value | "This phone already has an account. If you make a new one, the old account is closed for good, with its friends and chats. This can't be undone." Buttons: "Go back", "Close it and make a new one" |
| "Sign out on this phone" | "Sign out for good?" "You can't get back into this account. People who aren't your friends will no longer see your profile. Your friends still see your name and can write to you, but you won't get it. Signing out doesn't delete your account. If you only want a break, just close the app." Buttons: "Stay signed in", "Sign out for good" |
| Storage error; the button "Sign in again" becomes "Make a new account" | "This phone can't open your account right now. Unlock or restart the phone and try again first. If you go on, you lose the account with its friends and chats." Buttons: "Try again", "Give up this account" |
| `SESSION_ENDED_TEXT` | "This phone can no longer open your account, and there is no way back into it yet. You can make a new account." |
| `STORAGE_SAVING_TEXT` / `STORAGE_SAVE_TEXT` | "Saving your account on this phone…" / "You're in, but this phone couldn't save your account. If you close the app, you may lose it for good." |
| `STORAGE_CLEAR_TEXT` | "You're signed out, but this phone couldn't forget your account. It may open again next time." |
| `SIGN_OUT_UNCONFIRMED_TEXT` | "You're signed out on this phone, but our server didn't confirm it. Other people may still see your profile, for up to a year." |
| Registration: `conflict` / `rate_limited` | "That handle is taken. Please choose another one." / "Too many new accounts or tries on this phone. Please try again later." |
| Registration: `suspended` | "You can't make a new account on this phone. If you think this is a mistake, write to <contact>." The address must exist before the first outside tester |

After "Close it" the app keeps the value for this screen, so a taken handle does not lead to the same question again.
D-351: when the event connection has failed three times in a row, the app asks for one renewal, also within the hour. Our server's 401 then ends the sign-in and shows `SESSION_ENDED_TEXT`.

## 7. Two questions for the user, before the first outside tester (D-269; deciding is enough)
**Question 1. Should a sign-in have a maximum age, however often it is used?** Today: none. A copied key works for as long as somebody uses it.
- (a) **Recommended:** none until recovery by email exists. From then on, whoever has confirmed an email enters a code once a year; without an email, no maximum.
- (b) One year for everybody, from now on. Everybody without recovery then loses the account after a year.
- (c) Never a maximum.

**Question 2. Should the secret key change at a renewal, so that a copied one stops working?**
- (a) **Recommended:** yes, together with recovery by email. The old key works until the phone has used the new one once.
- (b) From now on. If something goes wrong while the key changes, the account is lost, because there is no way back yet.
- (c) Never.

## 8. What the email task must take over
"Get my account back" stands before "New account"; the question of 3.1 names it; an account with a confirmed address is not closed without that offer. A closed, suspended or banned account cannot be recovered. A recovery ends all older sign-ins, otherwise T-014 Part B comes first (D-114). Still open there: what happens to an account that already lives on the phone, how the address is stored, and the answers of section 7. Part A closes no account with a confirmed address, because none exists yet.

## 9. Slices (tests first; lines with tests, estimated)
| # | Slice | Area | Lines | Needs |
|---|---|---|---|---|
| S0 | Two header names and the value's form | `packages/shared` CRITICAL, orchestrator | 30 | nothing |
| S1+S2 | The year; hash, trigger, lines, indexes (one PR, D-350) | `auth/**` CRITICAL | 300 | nothing |
| S3a | Question, replacement, `accountUsed`, copies | `auth/**` CRITICAL | 400 | S0, S2, and 026 on `main` |
| S3b | Limit of three, handle taken again | `auth/**` CRITICAL | 150 | S3a |
| S4 | One-direction block, held requests | `friends.ts`, `profiles.ts`; review as CRITICAL | 280 | S3a |
| S6 | Hidden without a sign-in | `profiles.ts`, `friends.ts`, `seed.ts`; review as CRITICAL | 150 | S2; after S4 (same files) |
| S5a | App: 364/366, texts, two warnings, D-351 | app | 300 | T-033 S3d; S6, or the sign-out text is untrue |
| S5b | App: the question at registration, error texts | app | 200 | S0, S3a, S5a |

All of them reach testers together; S1+S2 can start now. Before S3a's and S6's briefs are fixed, the builder runs the full suite once and lists every test that turns red.

**S1+S2.** Registration and renewal give 365 days; 5 days left become 365; an expired one gets 401. A phone registered before the file is found in either letter case. `main`'s own INSERT on the new tables: known phone and banned phone refused, new phone stored only as a hash. No column, log line or reply holds an install id. The checks refuse a closed account with a hash and two living accounts in a line. *May change:* `session-routes.test.ts:127-128`; `consent-migration.test.ts:46-62` (the ids are NULL now).
**S3a.** (1) Used account, no value: 409 with the value, nothing written. (2) Right value, with the old sign-in expired, ended or valid: 201, old token 401, socket closed. (3) **A late earlier registration after the new account is used: 409, its sign-in lives.** (4) Never used: 201 without a value. (5) Each kind of use alone makes an account used. (6) Suspended, banned: the same 403. (7) A stranger's handle: 409 without the value, O alive. (8) Two first registrations at once with different handles: one account, no false "handle taken". (9) Copied blocks both ways over three accounts; *block first, then replacement*: N blocked; two people at once: blocked. (10) Renewal, sign-out, saving a profile and an event against a replacement. (11) Friend list, profile and chat as after a block. (12) The value differs from a plain digest of the id and appears in no log.
The key `(0, 0)` is the same for all suites in the shared test database: these tests watch only their own connections. *May change:* the whole test around `backend.test.ts:271`, because its later lines use the account that a second registration now replaces; and `:2077` (a never-used account is replaced, so 201 until the rate limit).
**S3b.** Three accounts that each sent one request and have no profile: the fourth gets 429. Five lost replies do not count. The old handle: the same phone 201, a stranger 409.
**S4.** (1) X's discovery, profile and request replies are equal with and without the late block. (2) S does not find X, S's request gets 404. (3) X's request: S gets no event, push, list entry or answer; X can cancel it and sees it run out. (4) Friends or a visible pending request: nothing changes. (5) *Replacement first, then the waiting block*: S is line-blocked. (6) S is replaced again: still line-blocked.
**S6.** Signed out, or run out: gone from discovery and profile, a new request gets 404; a friend still sees the name and the chat. X's view of a signed-out S is the same with a held and with an ordinary request. *May change:* tests that insert accounts by SQL without a sign-in and then look for them.
**S5a, S5b.** The table of section 2 with a clock. No sign-out, erasing or closing without the second tap, from every screen. A 401 closes an open question, and a late tap does nothing. A 409 with a value asks; one without says "taken". The value is sent once confirmed and forgotten when the screen goes. Three failed connections lead to one renewal.

## 10. Not verified
- The new parts of this revision as code: the question, held requests, the restart in step 7. (P-ok) covers discovery with the one-direction rule and the sign-in condition; no phone was used.
- That every pair action holds the shared account key: I read block, request, report, chat and the friendship check, not all of `consent/` and `calls/`. The builder of S3a lists them.
- That an iPhone keeps the install id after the app is deleted (Expo says so, and not to rely on it).
- Store pages were read on 2026-12-23, through a tool that partly summarises: developer.apple.com/app-store/review/guidelines (2.2, 5.1.1(v)), developer.apple.com/testflight, support.google.com/googleplay/android-developer/answer/9845334, /13327111 and /10787469.
