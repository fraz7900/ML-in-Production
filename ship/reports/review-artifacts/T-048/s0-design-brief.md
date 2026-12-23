# T-048 S0: design "keeping one's account" (D-341 answered in D-349)

You wrote `account-loss.md`; the user took all four recommendations. No read-back is needed. Now the design from which slices can be built. At most 180 lines, exact, in the manner of `ship/reports/review-artifacts/T-041/t041-s4-rooms.md`.

## Decided by the user (do not ask again)
1. A sign-in lasts **one year after the last use**.
2. A phone whose account has no valid sign-in left **may make a new account**. Blocks that others placed on the old account also count for the new one; the phone of a suspended or banned account stays refused; the old account stays closed.
3. **Recovery comes together with email sign-in**, not later.
4. **Email stays optional.** The app says plainly that an account without it cannot be recovered.
Also: a warning before "Sign out on this phone" and before "Sign in again".

## Design
**Part A, before the first outside tester (no email needed):**
- The one year: server constant, existing sign-ins, the limit for renewals, a maximum age (D-267 says it is decided with email recovery: keep it so). The app renews when fewer than 29 or more than 31 days are left (D-339): with a year it would renew every hour of use; give the right rule (about once a day), and who changes it first, so that an old app and a new server, or the reverse, do no harm.
- The new account on the same phone: `accounts.install_id` is unique today (`auth/routes.ts:47-62`, `001_core.sql`). How the old account is recognised and closed; what "no valid sign-in left" means exactly (expired, signed out, erased on the phone while the server still holds it as valid: this last case is the ordinary one after "Sign in again" or a new install, and the server cannot see it. Say what it does then). What a stranger with a copied install id could do with it; limits for repeated accounts.
- Blocks and bans that carry over: which rows count for the new account, without telling either person anything (D-345: nobody learns of a block). A chain of several accounts. What about the OLD account's own blocks, friends, requests, chats, reports? What we must not promise: another phone, or a new install on Android, gets a new install id, so the rule does not hold there; say it plainly for the user.
- The old account: what others see of it (friend list, chats), its handle (free again or not), its data (deletion is a right: `docs/store-readiness.md`).
- The warnings: where, the exact words, in plain English.

**Part B, with email sign-in (only as far as needed so that Part A does not have to be undone):** what recovery needs from Part A; which decisions belong to the email task (rotating key, maximum age, ending older sign-ins).

**Then:** slices of about 400 lines with tests first, the critical ones marked (`auth/**`, `safety/**`, `packages/shared/**`: contract changes go through the orchestrator); migrations with their locks; an old server or app beside a new one; the dangers and the test for each; what you did not verify. New questions to the user only if something really cannot follow from the four answers.

## Read
Main checkout, read only, tracked files with `git show origin/main:<path>`: `PROJECT.md`, `docs/project-map.md`, `docs/threat-model.md`, `tasks/T-033.md`, `docs/store-readiness.md`; `ship/decisions.md`: D-114, D-252, D-267, D-269, D-276, D-339, D-341, D-342, D-345, D-348, D-349; the code of the server on `origin/main`; the app at `0b0bbcef` (S3c).

## Rules
Design only: no code, no change to a tracked file, no commit, no push, no install, no fetch. Write to `data/t048-design.md`; I copy it. Commands as in D-331. Nothing about this project goes to an outside service. Finish with a short message: the slices with their size, what surprised you, what is open.
