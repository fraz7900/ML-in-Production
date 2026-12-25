# T-048 S5a and S5b: signing out is a decision, and a phone that has an account is asked

Two things in the app would cost a person their account or leave them stuck, and both are needed before anybody outside uses it:
- **"Sign out on this phone" works with one tap** and says nothing. There is no way back into the account.
- **Registering again on a phone that already has a used account** gets a 409 from the server that asks "close the old one?". The app does not know this answer and shows a general error, for every handle.

**Read:** `ship/reports/review-artifacts/T-048/design.md` in the main checkout (`/home/fraz79/projects/paseo-trial-repo`): sections 2, 3.1, 6 whole, and the test paragraph "S5a, S5b"; the last part of `packages/shared/src/auth.ts` (the two headers); in the app `App.tsx`, `session/authController.ts`, `api/client.ts`, `api/errors.ts`, `screens/RegisterScreen.tsx`, `screens/SuspendedScreen.tsx` (two taps, half a second, a warning that Android says: the model), the three places with "Sign out on this phone", `events/`; the server's `auth/replace.ts` for what it answers. The design is older than the suspended screen: where they differ, the code of today wins, and you tell me.

**Two slices, two branches, one after the other.** `npm run build:shared` first. For each: the red tests first.

## S5a: `agent/T-048-s5a-sign-out` from `54abbd56`
1. `RENEW_BELOW_MS` and `RENEW_ABOVE_MS`: 364 and 366 days (section 2's table with a clock).
2. `viewmodel/accountTexts.ts` with the words of section 6, word for word, and the storage and session texts changed to them. A text that stands elsewhere today moves; it does not stand twice.
3. **"Sign out for good?"**, a screen of our own in `App.tsx`, from every place that signs out on purpose; "Give up this account" at the storage error likewise in two steps. "Stay signed in" stands where the first button was or is reached first, so that a double tap keeps the account; the button that signs out takes no tap for `CALL_TAP_GUARD_MS`. The question closes by itself when the state changes underneath (our 401, a suspension, a call that comes in: the call is seen and can be taken). A running call or practice call: signing out ends it as today, after the second tap only.
4. **D-351:** after three failed connections of the event socket in a row, one renewal, also within the hour; our 401 then ends the sign-in with `SESSION_ENDED_TEXT`. Not on every further failure; the count starts anew after a connection.
5. **Tests for F-T-053-161** (four faults that turn nothing red; probes in `ship/reports/review-artifacts/T-053/s2a3-opus-r2/`), as a commit of their own.
About 300 lines; past 400 stop with the cut.

## S5b: `agent/T-048-s5b-one-phone` from the head of S5a
1. **The client** gives the caller the value of `Existing-Account` with a 409 to a registration (checked with `ExistingAccountValue`; malformed or absent: an ordinary 409), and sends `Close-Account` when told to. Never logged, stored or shown.
2. **The question** "This phone already has an account..." with "Go back" and "Close it and make a new one", guarded like the sign-out (the closing cannot be undone). Then the same registration goes out once more with the value. "Go back" keeps what was typed.
3. **The value lives in memory only**, until the registration has succeeded or the person leaves the screen: a handle that is taken after "Close it" does not lead to the same question again. If the server names ANOTHER account, it asks again.
4. **Texts at the registration:** a 409 without a value "That handle is taken...", 429, and 403 `suspended`: "You can't make a new account on this phone." with "If you think this is a mistake, write to ..." only when `CONTACT_ADDRESS` is set. No answer: as today; a repeated registration is safe on the server.
5. A late answer, a second tap, an app in the background: nothing is closed that the person did not confirm on this screen, and nothing twice.
About 200 lines; past 300 stop with the cut.

App only: no change in `packages/shared` or the server. `test:e2e` runs the app's client against the real server: if the way with the question fits there in a few lines, add it; else say so.
Checks for each slice: its tests and neighbours, typecheck, lint, the full app run once (`npm test -w @yaarian/mobile -- --maxWorkers=6`), `bash scripts/check.sh`; `test:e2e` at the end of S5b. Deliberate faults for every promise, own cache folder each.
Commands: files with your write or edit tool; no heredoc, no `python3 -c`, no `sed`, no `awk`, no variable in a redirect, no `rm`/`mv`, never `npx`; short single steps. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean` (dry run first); files of others stay. No fetch, no install, no container, no pull request. Commit and push every step (ordinary push; commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`). Nobody pushes to `main`, force-pushes or deletes a branch. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details.
Texts `data/pr-t048-s5a-body.md` and `data/pr-t048-s5b-body.md` (what a person notices; tests and faults; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`). Open cases: collect while reading, then stop once with options and your recommendation.
Finish each slice with: head, lines, each point with its test, results, what you are not sure of. After S5a go on with S5b without waiting for me.
