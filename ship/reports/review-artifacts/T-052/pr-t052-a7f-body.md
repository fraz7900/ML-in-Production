# T-052 A7f: the small points of the open chat and of the guards

App only. Two stacked slices, because one would be over 400 changed lines.

| Slice | Branch | Head | Changed lines |
|---|---|---|---|
| A7f (points 1, 2) | `agent/T-052-a7f-order-and-spread`, on A7d `ff150c47` | `e21d2484` | 339 |
| A7f2 (points 3 to 5) | `agent/T-052-a7f2-said-and-guards`, on A7f | `39e70e17` | 310 |

The first red commit (`38ae1d21`) holds the tests of both. The fix commit of A7f moves the tests of points 3 to 5 to a file that comes with A7f2. Two tests for A7b1's promises (c5, c6) are in A7f.

## A7f
- **F-T-052-287:** profile readings, search readings and the name on a request's report panel have an order. An older answer that comes last changes nothing. A "Show more" that lands during a reading stays.
- **288:** "This profile is no longer available." only for the profile on the screen.
- **290:**
  - A return and a connection that opens within 2 s are one refresh. A return waits 2 s; with no connection by then, up to 5 s more. The connection's opening reads at once. A return within 2 s after an opening reads nothing.
  - The first wait before a reconnection is 0.5 to 6 s (before: 0.5 to 1 s). 1000 phones let go by a restarting server arrive at about 200 a second at most (before: about 2000). Later waits are as before.
  - The first status question of a refused phone waits 0 to 10 s (about 100 a second for 1000 phones).
  - **Proposal, built:** an open search reads only the first page. That page takes the list's place, and "Show more" brings the others anew. A person who was further down loses the later pages until they tap it. The app does not know which page is in sight.

## A7f2
- **289:** an error line that comes beneath another screen is drawn and said when it is seen, once. This holds for every such line: the closed chat, the closed profile, the report-only views and the unknown deletion.
- **302, 291:** tests notice the reviewer's seven breaks and the two of A7b1.
- **303:** "Yes", "Not now", "Report or block" (on a card that moved) and the report's "Block" do not take a touch that began inside the second. These screens stay switched off.
- **301:** repaired by A7c. The reviewer's probe "dragged away, then a screen reader's activation" passes in all four places.

## Older tests changed, all because of the new waits
`clientSync.acceptance` A3b, `misc`, `consentContract`, `renewAfterRefusals` (first wait), `signOutQuestion` (first question), `a7dFixes` (first question), `openChatGone` (waits; a second page is no longer read again).

## Checks
- Full app run on the final head: 241 suites, 3694 passed, 10 todo. On A7f before its last three tests: 240 suites, 3677 passed; `openChatGone` was run after them.
- Typecheck, lint, `bash scripts/check.sh`: 0.
- 29 deliberate faults, each loaded, each red; control green.
- Real React (the reviewer's probes): tabs, chat, report forms, call, return, sign-out, closed chat, report-only view, search. Own drawing of a chat closing beneath a call, the request's card and its report: pass; with the repair of 289 taken out, red.
- The probes needed two changes: a return now waits, and React Native ends a dragged touch up to 130 ms later. One case still fails at its second ring (the harness uses the same call id again), after its checks for 301 passed.

## Not sure
- Nothing was tried on a phone or against a real server.
- The load numbers are arithmetic, not measured.
- A return still asks the account status once from the app and once at the opening, and calls read for themselves. Both were left.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
