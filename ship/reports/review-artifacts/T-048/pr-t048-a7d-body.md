## T-048 A7d: one rule for the check, a closed door after deletion, words only with their status

App only. Branch `agent/T-048-a7d-last-points`, from A7c's head `eea56886`.

**Also fixes a crash that A7b1 brought in, F-T-052-286, BLOCKER (so A7c must not go out without this):** `ReportPanel` had `useEffect(() => onOpenChange?.(open), ...)`. The chat and the profile pass a function that returns a boolean, React calls an effect's return value as its clean-up, and the app went blank ("destroy is not a function"). The test stand-in ignored such a value; it now refuses it.

### Points (`__tests__/a7dFixes.test.ts` unless named)
| Point | What holds now |
|---|---|
| F-T-048-491, 492, 493, 471 | One rule in the controller: from the third refused connection the status is asked at once, then every 5 to 7 minutes, and at a return to the app after more than a minute. One question out at most. It ends when the connection opens or the person is signed out, suspended or deleted; an answer asked for before the connection opened opens and bars nothing. No renewal is part of it any more |
| F-T-048-487 | No signed-in app without a live scope; a 401 held during a deletion redraws at once, so the socket closes then |
| F-T-048-486 | A stopped socket says nothing |
| F-T-051-359 | The table names every server word with its statuses; a test reads the server's source and compares both ways |
| F-T-051-360 | Under the question about the old account the registration form is silent; seen again, it says what is still true |
| F-T-051-385 | "Make friends and chat now; voice calls are coming soon." |
| A7b1's open case (a) | A report with words in it keeps the report view when the person goes (`openChatGone`) |

### Numbers for point 1
Per phone, while the connection stays refused: one question at the third failure (a few seconds into an outage, spread by the socket's own random waits), then 8.5 to 12 an hour, plus returns to the app, each at least a minute after the last. 1000 phones in an hour-long outage: about 10,000 to 13,000 status requests, about 3 a second, with one burst of about 1000 in the first seconds. The burst is what the code before did too (a renewal at the third failure).

### Every client made from a session without the scope's guard
1. `appOwner.ts`: renewal, sign-out, account deletion, account status. The controller's own calls for one given token; they must work with no scope and send nothing else.
2. `SignedInApp.tsx`: the fallback `rootApi.forSession(token)` when no scope is passed. `App.tsx` now never does that; only tests do.

### Older tests changed, each because the rule or the table changed
- Replaced: the renewal-on-refused-connections tests (441, 352, 471, most of D-351) in `renewAfterRefusals`, `signOutQuestion`, `a7cFixes`.
- `deleteAccount`, `deleteScreen`, `lateAnswers` used `renewNow` only to have "a renewal now": `test-support/renew.ts`.
- `consentContract`: each word with the status the server sends. `s2AstraUi`: its own effect wrapper returned a number.

### Checks
Full app run: 239 suites, 3667 passed, 10 todo. Typecheck, lint, `bash scripts/check.sh`: 0. 25 deliberate faults, each loaded and each red; control green.
A walk with a real React (scratch, not committed) drew, redrew and left the screens A7b1, A7b2, A7c and A7d touched: 5 paths, no error. With the old effect line put back, 3 of the 5 fail.

Astra's reproductions on this head: deletion (2), old socket, both status races, question and not_found pairs are green (the deletion rows need `insertInContainerBefore` added to the probe's mount; the harness lacks it). Three sleep rows end barred as wanted but count 2 or 3 status questions, not 1: a suspended screen also asks at a return and after a renewal. The two "report invalid_request" rows fail before and after the change; with a real React they ran into the crash above.

### Not certain
- Nothing was tried on a phone. The elapsed clock and timers may stand still in sleep; the return to the app covers it by the date.
- While a deletion's end is unknown and the key is dead, the person sees only the notice and "Delete my account" under the deletion screen.
- The walk did not draw: the practice card's report panel (practice screens are switched off), "Show more", the unreadable-storage screen.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
