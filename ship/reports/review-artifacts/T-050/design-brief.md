# T-050: confirming an email address, and getting an account back with it (design only, no code)

Yaarian is a friends-first calling app with pseudonymous accounts: an account belongs to an installed app, there is no password and no address. Practice calls between people who are not friends need a confirmed email address on both sides; the server already has the column `accounts.email_confirmed_at` and asks for it, but nothing writes it. This design says how an address is confirmed and how a lost account is recovered with it.

**Decided by the user, fixed:**
- D-252: "verified" means a confirmed email address for now. The address is never visible to any client except, where needed, to its owner.
- D-341, answered in D-349: email stays **optional**, and the app says plainly that an account cannot be recovered without it; **recovery ships together with** confirming; a phone that lost its sign-in may make a new account (built in T-048); a sign-in lasts one year after the last use.
- D-276: practice calls need the legal and age work before they are switched on.

**Read** (main checkout `/home/fraz79/projects/paseo-trial-repo`, read only, narrowly): `PROJECT.md` "yaarian" (privacy: no address in payloads, tokens, logs; dependencies: exact pins, registry only, 14 days old, no install scripts); `docs/threat-model.md`; `ship/decisions.md`: D-252, D-267, D-276, D-341, D-349, D-350, D-352, D-354 if about accounts, D-449; `ship/reports/review-artifacts/T-048/design.md` (accounts, lines, replacing) and `T-033/account-loss.md`; the joined code at `91894509` (branch `agent/T-041-practice-trunk-2`): `services/backend/src/{auth,config,logging,limits}`, `migrations/028*`, the app's `session/`, `screens/RegisterScreen.tsx`, `SettingsHome`, `viewmodel/practiceTexts.ts` (`EMAIL_NOT_CONFIRMED_TEXT`).

**Your folder** is in my message. `git switch --detach 91894509`; change no tracked file.

**The design answers:**
1. **Storage:** what is stored of an address, how (plain, encrypted, a keyed hash for looking up), who can read it, for how long, what happens at closing an account, on the same phone's new account, at a ban; one address for one account or several; addresses that differ only in capitals, dots or a plus part.
2. **Confirming:** code or link (say why); length, life, tries, how often it can be sent, for each address, account, phone and in all; what the server answers so that nobody learns whether an address is in use; a code read aloud or stolen; an address typed wrongly; changing and removing it.
3. **Recovery on a new phone:** steps; what happens to the old sign-ins, friends, blocks, bars, open requests and calls; an account whose address was taken over; an account that is suspended; two phones at once. It must fit T-048's replacing of accounts.
4. **D-352 (open, the user has not answered):** whether a sign-in has a maximum age and whether its key changes when it is renewed: say what your design needs, and put both again as short questions if they are still needed.
5. **Sending the mail:** what kind of service is needed (features, not a shop window), what it learns about people, where its key lives, what happens when it is down; a stand-in for tests and for local development that sends nothing; no package without the rules of `PROJECT.md`. **No account is opened, nothing is bought, nothing is sent.** Name two or three sorts of solution with their running cost as a question for the user; look prices up only on the providers' public pages and say when you read them.
6. **Abuse and law, as far as the code is concerned:** mail bombing of a stranger, guessing codes, finding out who uses the app, minors; what the privacy notice must say (a list for the legal work, no legal text).
7. **The app:** where the person meets it (after registering? in Settings? at the practice part of a profile, where "Confirm your email" stands today?), every text in simple words, what it says without an address; screen reader; no new permission.
8. **Slices:** each at most about 350 changed lines, half tests, in order, each with files, tests, one deliberate fault for each promise; which can start at once with the stand-in mail and which wait for the user. `packages/shared` is written by the orchestrator: give the wished shapes and comments.
9. **Threats you looked at and rejected solutions,** short.
10. **Questions for the user:** numbered, each on its own, with options a and b and a recommendation, only what is really the user's.

At most about 350 lines, in simple words. **Result:** `data/t050-email-design.md` at the root of your folder. The repository is public: no real address, name, account or key anywhere, also not as an example (use `example.com`).
**Commands:** short plain ones; read with your read tool, not `sed` or `awk`; no heredoc, no variable in a redirect, no `rm`/`mv`; if dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way. No push, no install, no container, no message to anybody outside. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`.
Finish with: the slices in one table, the questions, the three weakest places of your design.
