# T-052 E9 (app): "Delete my account", and T-053 S2b: the small points before the first outside test

A person can delete the account in the app from the first day of the outside test (D-505). The contract is made: `packages/shared/src/deletion.ts` and one word in `access.ts` and `account-status.ts` (commit `7e1bdb97`): read every sentence, it is the promise. The server's half is built beside this; you build against the contract, with the stand-ins that the app's tests use.

**Read:** the contract; in the app `App.tsx`, `session/authController.ts` (sign-out, suspension, the storage), `api/client.ts` (`deleteSession`), `screens/ConfirmScreen.tsx`, `SignOutQuestion.tsx`, `SuspendedScreen.tsx`, `SettingsScreen.tsx`, `RegisterScreen.tsx`, `ui/useLeaveQuestion.ts`, `viewmodel/accountTexts.ts`, `suspendedTexts.ts`; the way of the sign-out question is the model (T-048 S5a, S5c).

**Two slices, two branches, one after the other.** Red tests first in each.

## E9: `agent/T-052-e9-delete-button` from `b4df189f`, then a plain merge of `7e1bdb97`; `npm run build:shared`
1. **Where:** "Delete my account" at the very bottom of Settings; "Delete it instead" on the question before signing out; and on the suspended screen, below everything else.
2. **One screen**, guarded like the sign-out question (what keeps the account comes first; the other button takes no tap for `CALL_TAP_GUARD_MS`; the back button keeps the account; a call that comes in is seen and wins; our 401 closes it):
   - Title "Delete your account?"
   - "Your profile disappears at once, and you are signed out. Your friends are not told, and your chats disappear for them too. After that we erase your profile, chats, calls and requests, and tell you by when."
   - "This can't be undone. We can't bring the account back."
   - "If somebody reported you, we keep that report and the message it is about for a limited time. Reports you sent stay too, for a limited time. A suspension or ban stays."
   - "To come back later you may need a new invitation code."
   - Buttons "Keep my account" and "Delete for good".
   Each sentence is an element of its own for a screen reader; the screen scrolls with large type.
3. **One request**, `DELETE /v1/account`, without a body; the app waits 10 seconds. While it waits: "Deleting your account…", no second tap, no way that signs out beside it.
4. **Only after the 200** the app clears its data, as the sign-out does (the store, the scope, the socket, the box of failed reports), and WITHOUT a `DELETE /v1/session` afterwards: the sign-in is gone already. Then the first screen says "Your account is deleted. What was in it is erased by <date>.", the date from `eraseBy` in the phone's language. If the phone cannot erase its data: "Your account is deleted, but this phone couldn't forget it. It can no longer be opened."
5. **No answer, 503, anything unreadable:** the sign-in stays, "We don't know if your account was deleted. Please try again." A second try may get the same 200. If the request surely never left the phone: "No connection. Your account was not deleted." Only then; in doubt the other sentence.
6. **401:** the sign-in is over, with today's text; the app does not claim that the account is deleted. **Suspended:** the same way from the suspended screen; the words "a suspension or ban stays" are true there too. An app that is too old may delete as well.
7. Nothing about the deletion is stored or logged on the phone, except what clears it.
About 300 lines; past 400 stop BEFORE the tests go on, with the cut.

## S2b: `agent/T-053-s2b-small-points` from the head of E9
1. **A contact address:** one constant, still `null` (the user makes the address later). With an address: on the suspended screen, at a registration that is refused with `suspended`, and below the deletion screen ("Questions? Write to ..."); as text that can be selected, no mail program is opened. Without one, nothing is shown and no sentence is cut in half. A test for both, with an invented address.
2. The open points of the last review: F-T-051-101 (an empty code refused again says so, once), 102 (an old error does not come back while typing), 103 ("Please update" said once at the registration), 104 (the reason after our 401 comes into a live line that was there), 105, F-T-048-412 (missing tests), and **F-T-048-411** (after a ring that was given up, "Sign out" works on the waiting screen and the profile setup). They stand in `data/reviews/t048-s5c-opus-r2.json` and `t051-h11b-opus-r2.json` in the main checkout, each with its repair; probes with a real React in `ship/reports/review-artifacts/T-051/h11b-opus-r2/`.
About 200 lines; past 300 stop with the cut.

App only: no change in `packages/shared` or the server. Checks for each slice: its tests and neighbours, typecheck, lint, the full app run once (`npm test -w @yaarian/mobile -- --maxWorkers=4`; look at `uptime` first), `bash scripts/check.sh`. `test:e2e` for the deletion comes when the server's half is there; say what it must show. Deliberate faults for every promise, own cache folder each, with proof that each has loaded. One test run at a time.
Commands: files with your write or edit tool; no heredoc, no `node -e` or `python3 -c` for edits, no `sed`, no `awk`, no variable in a redirect, no `rm`/`mv`, no `git checkout` of files, never `npx`; short single steps; a new log gets a new fixed name. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean` (dry run first); files of others stay. No fetch, no install, no container, no pull request. Commit and push every step (ordinary push; commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`). Nobody pushes to `main`, force-pushes or deletes a branch. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details.
Texts `data/pr-t052-e9-body.md` and `data/pr-t053-s2b-body.md` (what a person notices; tests and faults; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`). Open cases: collect while reading, then stop once with options and your recommendation.
Finish each slice with: head, lines, each point with its test, results, what you are not sure of. After E9 go on with S2b without waiting for me.
