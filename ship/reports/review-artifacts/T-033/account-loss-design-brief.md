# Design note: people who lose their account (question for the user before the beta)

**Read-back first (D-283).** Answer five lines (goal; the larger feature; what must not be touched; what depends on this; what you do not know), then STOP until the orchestrator replies.

## Why
Yaarian accounts are pseudonymous: no email, no phone number, no password. The sign-in on the phone IS the account. It lasts 30 days and the app renews it about once on every day of use (D-339). So an account is lost for good when somebody stays away for more than 30 days, loses or changes the phone, deletes the app, or when its storage is lost. Friends and chats are gone with it. A slice of T-041 also adds a column for the time at which an email was confirmed (D-252): find out in the specs and decisions what is planned there and whether it could serve here.

## Write (at most 120 lines, plain words, for a person who is not a developer to decide from)
1. The ways in which an account is lost today, each with: how often in ordinary use (only what can be known; mark guesses), and what the person sees.
2. The options, at least: (a) longer sign-in or one without an end for a phone that is still used; (b) a recovery code that the person writes down; (c) an email address, optional, only for recovery; (d) passkeys, or the phone's own backup of the key (iCloud Keychain, Google); (e) moving to a new phone with a code from the old one; (f) nothing, but say it clearly in the app. For each: which losses it solves; what new data we would hold (PROJECT.md: no email, phone or name in any payload that a client sees, or in a log); what a thief or an ex-partner with the phone, the code or the mailbox could do; what it means for bans, blocks and the rule of 18+; cost to build in slices of about 400 lines; what Apple and Google demand (also for deleting an account).
3. A recommendation in two steps: the smallest thing before the beta, and what may follow.
4. The questions for the user: numbered, each on its own, with options and a recommendation (PROJECT.md, "Human decisions").
5. What you did not verify. Statements about platforms need a source from the vendor's own documentation, with the date.

## Read
In the main checkout `/home/fraz79/projects/paseo-trial-repo` (read only; tracked files with `git show origin/main:<path>`): `PROJECT.md`, `docs/project-map.md`, `docs/threat-model.md`, `tasks/T-033.md`, `tasks/T-041.md`; `ship/decisions.md`: D-252, D-289, D-330, D-335, D-336, D-338, D-339 and the entry about the sign-in that keeps its token (search for "account recovery"). The app's storage: `projects/yaarian/apps/mobile/src/session/`; the server's: `projects/yaarian/services/backend/src/auth/`.

## Rules
Design only: no code, no change to a tracked file, no commit, no push, no install, no account anywhere. Write the note to `data/account-loss.md` in your folder; I copy it. Nothing about this project (name, idea, texts) goes to a search engine or another outside service: search only for the platforms' general documentation. Commands as in D-331 (new files with the Write tool, full paths, short plain commands). Finish with a short message: the recommendation in three sentences, and what surprised you.
