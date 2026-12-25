# T-053 S2a: the app of a suspended person keeps the key and says so

The server now answers 403 `suspended` instead of 401 to a suspended or banned person (S1a) and can say until when and why (S1b). Today's app keeps its key at a 403, but shows "This call can't be made right now" everywhere. This slice gives such a person one true screen.

**Read:** `packages/shared/src/account-status.ts` (its comments are the rules); `pr-t053-s1a-body.md`, `pr-t053-s1b-body.md`; F-T-053-79 in `data/reviews/t053-s1a-opus-r1.json`; `data/reviews/t053-s9d-opus-r2.json` with `s9d-opus-r2/`; the app: `api/client*`, `api/errors.ts`, `session/`, `SignedInApp.tsx`, the calls' runtime, `practice/`, the event socket, `docs/client-sync.md`; T-048's texts for a refused registration.

**Branch:** new `agent/T-053-s2a-suspended-screen`; **first commit:** the ordinary merge of `e68091c5` (S9d, the app) and `4ff6e61c` (server and contract: S1a, S1b, S0, S1c). `npm run build:shared`.

1. **Second commit, the open points of S9d:** 106 (the half second starts only when the button under the finger changes, never again for the same button), 107, 108, 109 (the probe first that catches a lost report behind a false thanks).
2. **One place in the client** recognises our 403 `suspended` before any other reading, for every method, also those with an error list of their own (consent confirmation, sign-out); a 403 of a stranger (a proxy's page) is not it. The key is never erased by it.
3. **What happens then:** everything that runs is closed once: call (microphone and room at once), socket, practice, lists, waiting reports stay in memory; then ONE screen instead of the app. No other screen, notice or sound comes through.
4. **The screen** asks `GET /v1/account/status` and says, word for word:
   - suspended with an end: "Your account is suspended until {date, time}." and the reason; without an end: "Your account is suspended while we look into something." for `review`, else "Your account is suspended."
   - the reasons: `rules` "Reason: our rules were broken." `harassment` "Reason: insults or harassment." `spam` "Reason: advertising or unwanted messages." `adults_only` "Yaarian is for adults only." An unknown word counts as `rules`.
   - banned: "Your account can no longer be used, because it broke our rules."
   - no answer: "Your account is suspended. We can't load the details right now."
   - a named, empty place for the contact address (question to the user; S2b fills it before release).
   Buttons "Check again" and "Sign out". The date in the phone's own language and time.
5. **When it is over:** "Check again", the app coming to the front, and a renewal look again; `active` opens the app as before, with fresh lists; never by the phone's own clock.
6. Sign-out from here works and warns: "If you sign out, you may not get back into this account." (S2b makes the full warning).
7. Screen reader: the screen is said once, a changed state again; everything scrolls at the largest type; buttons at least 48 high.
8. Tests, red first, one deliberate fault for each promise: every method of the client gets the 403 and keeps the key; a call, a chat with typed text, a practice request at that moment; suspended at start, in the middle, lifted, prolonged, banned; an older server (404 for the status).

About 330 lines without the merge and the second commit; past 400 stop with the cut BEFORE the last tests (I expect: client and closing first, the screen second). No change in `packages/shared` and the server. Checks, commands (no heredoc, no `sed`, short single steps), text (`data/pr-t053-s2a-body.md`) and finish as before; the full app run once. The repository is public. Open cases: collect while reading, then stop once with options and your recommendation.
