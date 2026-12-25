# T-051 H12b and H11: the app says its version, shows "please update", and asks for an invitation code

The contract is `packages/shared/src/access.ts` (commit `a1255c39`): read every sentence, it is the promise. The server's halves are built beside this (H12a, H10). **Both must be in the first app that leaves the house;** it cannot be taught later.

**Read:** `access.ts`; in the app `api/client.ts`, `api/errors.ts`, `session/appOwner.ts`, `session/authController.ts` (`register`, `suspended`), `App.tsx` (the `cover` of `SignedInApp` and how `SignOutQuestion` uses it), `screens/RegisterScreen.tsx`, `ui/kit.tsx`, `viewmodel/accountTexts.ts`, `viewmodel/errorText.ts`, `viewmodel/safetyOutbox.ts` (only: how it sends).

**Two slices, two branches, one after the other.** Red tests first in each.

## H12b: `agent/T-051-h12b-please-update` from `d913d17f`, then a plain merge of `a1255c39`; `npm run build:shared`
1. **Every HTTP request carries `Client-Version: <APP_VERSION>`**, signed in or not; pinned like `Accept`, so no caller can change it. One test over all methods of the client.
2. **The two words** of `AccessRefusal` are known codes. A 403 `client_too_old` to ANY request is told to one place (as `onSuspended` is), and the request fails as an ordinary refusal: the key stays, nothing is erased, no renewal is started, the box of reports goes on trying. Only our own word counts; a proxy's 403 does not.
3. **The notice, signed in:** a cover over the app, "Please update Yaarian" and "This version is too old and no longer works properly. Get the new version the same way you got this one." Button: "Not now". It says itself to a screen reader, and the app beneath is silent and out of reach, as with `SignOutQuestion`.
   - A call or practice call that runs or comes in is on top and works as always; the cover waits for its end.
   - "Not now" lifts it, because a person must still be able to block, report or take a consent back. It does not return for each further refusal, only when the app comes back to the front or starts again. While it is lifted, one line at the top says "Please update Yaarian."
   - When the app comes to the front, it asks once (`GET /v1/catalog`, which needs no sign-in); an ordinary answer takes the notice away. No timer, no loop.
   - The suspended screen stands before it.
4. **Signed out:** the registration screen shows the same words above the form, and "Continue" may still be tried.
About 220 lines; past 320 stop BEFORE the tests go on.

## H11: `agent/T-051-h11-invitation-code` from the head of H12b
1. **The first try goes without a code.** Only after 403 `invitation_required` does the field "Invitation code" appear, with "Yaarian is open by invitation for now. Enter the code you were given." Nobody whose phone has an account ever sees it.
2. **The code** is read with `readInvitationCode`. Not a code: it is not sent, and the person reads "That doesn't look like an invitation code. It has 16 letters and numbers." The field takes capitals, no correction, no suggestions, no saving by the phone's password service.
3. **Refused although one was sent:** "This code doesn't work. Check it, or ask for a new one." The server does not say why, so we do not guess.
4. **It goes with every further try of this registration** in `Invitation-Code`, also with `Close-Account` and after a handle that was taken, and is forgotten when the registration has succeeded or the screen goes. Never stored, logged or put into an error.
5. Everything typed before stays. A second tap sends nothing twice.
About 180 lines; past 280 stop BEFORE the tests go on.

App only: no change in `packages/shared` or the server. Checks for each slice: its tests and neighbours, typecheck, lint, the full app run once (`npm test -w @yaarian/mobile -- --maxWorkers=6`), `bash scripts/check.sh`; `test:e2e` at the end of H11. Deliberate faults for every promise, own cache folder each. One test run at a time.
Commands: files with your write or edit tool; no heredoc, no `node -e` or `python3 -c` for edits, no `sed`, no `awk`, no variable in a redirect, no `rm`/`mv`, never `npx`; short single steps; a new log gets a new fixed name. A code that you invent for a test may be stopped by the secret scanner at the commit: mark that very line with `// pragma: allowlist secret`, nothing else. If dcg blocks a command: stop that step, report code and command, do not reach the same thing in another way; nobody uses `dcg allow-once`. Scratch only in `data/<name>` at the root of your folder, cleaned at the end with `agent-scratch-clean` (dry run first); files of others stay. No fetch, no install, no container, no pull request. Commit and push every step (ordinary push; commits end with `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`). Nobody pushes to `main`, force-pushes or deletes a branch. Never touch `t-039-201-review-opus` and `t-039-s4-3-computer`. The repository is public: no personal or device details.
Texts `data/pr-t051-h12b-body.md` and `data/pr-t051-h11-body.md` (what a person notices; tests and faults; results; limits; last line `🤖 Generated with [Claude Code](https://claude.com/claude-code)`). Open cases: collect while reading, then stop once with options and your recommendation.
Finish each slice with: head, lines, each point with its test, results, what you are not sure of. After H12b go on with H11 without waiting for me.
