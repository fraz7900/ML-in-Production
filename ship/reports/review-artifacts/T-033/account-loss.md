# People who lose their account: what to do before the beta

Design note, 2026-12-23. It proposes; you decide. "Guess" marks what nobody has measured.

## Already decided (not asked again)
- "Verified" means a confirmed email address; the address is never shown to other people (D-252). Both people need one before a practice call (D-276).
- A sign-in may be renewed without a limit for now. Changing the secret key inside a sign-in, and a maximum age, are decided together with email recovery, before the first outside tester (D-267 answer a, in D-269).
- Email recovery is named there and in the plan ("an account is recovered on a second phone", mid-February), but no decision says when it must be finished, and there is no task for it yet.

## Short answer
**Email recovery solves most of this.** Three small gaps are left: the time until it exists, people who give no email, and a fault found while writing this note: **a phone that lost its sign-in usually cannot make a new account either.**

## 1. How an account is lost today
The sign-in on the phone is the only key. It ends 30 days after the last renewal. The part of the app that renews it is built but not merged (#200 and the slice after it). Until then every account ends 30 days after it was made.

| What happens | How often | What the person sees |
|---|---|---|
| Away for more than 30 days | Common for an app used now and then (guess) | iPhone and Android: the registration screen, sometimes with "Your sign-in is no longer valid. Please register again." |
| New, lost or broken phone | Every person, once every few years (guess) | Registration screen on the new phone. Our key is deliberately kept out of phone backups (D-114) |
| App deleted and installed again | Common (guess) | Android: always lost. iPhone: usually still there, but Expo says not to rely on it [1] |
| Presses "Sign out on this phone" | Some (guess) | Signed out at once. **No warning that the account is gone for good** |
| The phone's secure storage fails, and the person presses "Sign in again" | Rare (guess) | That button erases the sign-in |
| Account suspended for a time | Rare; no staff tool exists yet | Looks like an ended sign-in, and the app erases the key. After the suspension the owner cannot return (F-T-033-207) |

In every case friends and chats are gone for that person, the old profile stays on the server without an owner, and its handle stays taken.

**The fault.** The app keeps a random number for the phone (the "install id"). The server allows one account for each number, ever, and signing out does not change it. So whoever is away for 31 days, or signs out, is told to register again, and then gets "Something went wrong. Please try again." each time. Trying again never helps. On Android, deleting and reinstalling the app gets around it; on an iPhone probably not even that. I read this in the code, and a server test expects the refusal. I did not try it on a phone.

## 2. The options, compared by the gap they fill

| Option | Solves | Does not solve | Cost (guess, slices of about 400 lines) |
|---|---|---|---|
| **Email recovery** (planned) | All rows above, for people who confirmed an address | People without an email; people who lost the mailbox too | 4 to 6, after the job worker that sends mail |
| **(a) Longer sign-in**, for example one year after the last use | Being away | New phone, deleted app, sign-out | Less than 1, server only |
| **(b) Recovery code** written down | All rows, if the code is kept | People who did not keep it (many, guess) | 2 to 3 |
| **(d) Passkey**, kept by iCloud Keychain or Google | New phone and deleted app, mostly within one brand | People without that backup; moves between brands are less certain | 3 to 5, and a website of our own |
| **(e) Code from the old phone** | Planned change of phone | Lost or broken phone, being away | 2 to 3 |
| **(f) Say it clearly** | Nothing, but no one is surprised | Everything | Less than 1 |

**What each means for safety**
- **Email.** New data: the address. We could keep only a scrambled fingerprint of it, enough to recognise the address when the person types it again; the email task must settle this. A mail company would also handle addresses. Whoever can read the mailbox, such as an ex-partner, could take the account and read the chats. So: the answer never says whether an address is known, codes are short-lived and limited in number, and a recovery ends the old phone's sign-in with a clear message there.
- **(a)** No new data. A thief with the unlocked phone can already keep the account for ever by using it. What gets worse: a stolen copy that nobody uses stays valid for a year, not 30 days. Until email recovery exists, the owner of a lost phone cannot end its sign-in, whichever length we choose.
- **(b)** New data: a fingerprint of the code. Whoever finds the paper has the account, and the owner cannot prove otherwise.
- **(d)** New data: a public key, harmless if leaked. Whoever controls the Apple or Google account may get in.
- **(e)** No lasting new data. A person with a minute at the unlocked phone could move the account to their own.
- **Bans, blocks, 18+.** With every recovery option the same account returns, so its blocks, suspension and 18+ statement stay. A banned account must not be recoverable. A *new* account is the risk: blocks do not follow the person to it. Today the fault above happens to stop that on the same phone, so its repair must not open that door (question 2).
- **Two phones at once.** The settings are only safe with one sign-in for each account (D-114). A recovery should therefore end all older sign-ins.

**What Apple and Google demand**
- Both: whoever can create an account in the app must be able to delete it in the app. Google also wants a web link for it [2][3][4]. Neither page I read demands account recovery.
- Apple: an app may not require personal information unless it is directly relevant to what the app does, or the law requires it [2]. That speaks for an optional email, asked for when a person wants practice calls.
- Apple's rule about offering a second kind of login applies when an app uses a third-party or social login [2]. Our own email code is not one.
- People who lost their account still have a right to have it deleted. The same emailed code can prove who they are on the web page. For people without an email this is unsolved; `docs/store-readiness.md` proposes a deletion code given at registration.

## 3. Recommendation
**Step 1, before the first outside tester (about 2 slices, guess):**
1. A sign-in lasts one year after the last use. The app needs no change: it already renews when the end is further away than it expects.
2. Repair the fault: a phone whose account has no valid sign-in left may register again, with the limits in question 2.
3. Say it clearly, at registration, and with a question before "Sign out" and "Sign in again": "There is no way back into this account yet."

**Step 2, the email task:** build recovery together with confirming the address, not later. The hard parts (sending codes, limits, screens) are the same. In that task also decide the changing key and the maximum age, as D-269 says, and let the server say "suspended" so that the app keeps the key.

**Not now:** (b), (d) and (e). Email covers the same losses. Look at (b) again if many people refuse to give an address; it could then also serve as the deletion code.

## 4. Questions for you
**Question 1. How long should a sign-in last on a phone that is not used?** Today it is 30 days; after that the account is lost for good.
- (a) **Recommended:** one year after the last use.
- (b) 90 days. Less time for a stolen copy, but a long break still costs the account.
- (c) No end at all.
- (d) Leave it at 30 days until email recovery exists.

**Question 2. A phone lost its sign-in, by a long absence or by signing out. Today it can never register again. What should happen?**
- (a) **Recommended:** it may make a new account. Blocks that others placed on the old account also count for the new one, and a suspended or banned account's phone stays refused. The old account stays closed.
- (b) It gets its old account back. Friendlier, but signing out then no longer protects: anyone holding the unlocked phone could go back in.
- (c) It stays refused, and the app says so truthfully.

**Question 3. Should the first version of email sign-in already include recovery?**
- (a) **Recommended:** yes, confirming and recovering come together. Practice calls wait a little longer for it.
- (b) No, first only confirming, so that practice calls can start; recovery follows. Until then a lost phone still means a lost account, even with a confirmed address.

**Question 4. What about people who give no email?**
- (a) **Recommended:** email stays optional. The app says plainly that the account cannot be recovered without it, and reminds them once, after their first friend.
- (b) Optional, and they can have a recovery code to write down (2 to 3 more slices).
- (c) Email is required for everyone. Simplest for us, but Apple's rule above may count against it, and the app becomes less private.

## 5. Not verified
- How often each loss happens: no numbers exist. All slice counts are guesses.
- The fault in section 1 was read in the code and a test, not tried on a phone.
- That an iPhone keeps our data after the app is deleted: Expo says so and says not to rely on it. Not tested.
- Passkeys: Apple says they sync through iCloud Keychain [5], Google that they sync through its Password Manager, also usable on iOS 17 or later [6]. The need for our own website comes from Google's prerequisites [7] and, for Apple, only from search results; Apple's own page could not be read.
- Whether Apple would refuse a required email address, and what privacy law says about a fingerprint of one. That is for the legal work.
- The price and choice of a mail company.

**Sources**, all read on 2026-12-23 through a tool that summarises pages, so check the wording before quoting it:
[1] docs.expo.dev/versions/latest/sdk/securestore (no date; SDK 58).
[2] developer.apple.com/app-store/review/guidelines, 5.1.1(v) and 4.8 (updated 2026-10-16).
[3] developer.apple.com/support/offering-account-deletion-in-your-app (no date).
[4] support.google.com/googleplay/android-developer/answer/13327111 (no date).
[5] support.apple.com/en-us/102195 (2024-09-16).
[6] developers.google.com/identity/passkeys/supported-environments (no date).
[7] developer.android.com/identity/passkeys/create-passkeys (no date).
