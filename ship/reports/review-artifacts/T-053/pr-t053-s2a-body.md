# T-053 S2a and S2a2: the app of a suspended person keeps the key and says so

**CRITICAL-adjacent** (sign-in handling in the app; no change in `packages/shared` or the server). Two branches, one on the other:

| Branch | Head | What |
| --- | --- | --- |
| `agent/T-053-s2a-suspended-screen` | `d1e6e04d` | merge of `e68091c5` and `4ff6e61c`, the open points of S9d, then client, closing and status, with a plain sentence on the screen |
| `agent/T-053-s2a2-screen` | `054c3a05` | the screen with its texts, "Check again", sign-out in two steps, speech |

## S9d open points (`69577111`, `4ff6d32a`)
- **F-T-053-106:** the half second starts when the call's screen comes or its buttons change, not at each new phase.
- **F-T-053-107:** "Close" on an ended call leaves nothing of a failed report's words.
- **F-T-053-108:** a report closed during "Try again" that fails again keeps its order, and a fate left open stays open.
- **F-T-053-109:** the probe for the lost report behind a false thanks is in the tests; it is red with its planted fault.

## S2a (`963f8a9f`, `d1e6e04d`)
- `ApiClient` recognises our 403 `suspended` in one place, before any other reading, for every request with a sign-in. A 403 of anybody else is not it. The key stays.
- The scope closes everything it owns except the box of reports, and makes nothing new until the suspension is over. `App` shows one screen instead of the app, which closes the socket.
- `GET /v1/account/status` is asked after the 403, on "Check again", at a return to the app, after a renewal, and once when an open socket closes (decision 2b). Only `active` opens the app. No answer and an older server's 404 change nothing. Our 401 ends the sign-in as always.

## S2a2 (`8b0f73fe`, `054c3a05`)
Texts word for word as in the brief. Decided with the orchestrator: a reason line with or without an end, none for `review` (1a); a failed "Check again" keeps the last answer and adds "We can't load the details right now." (3a); sign-out in two steps (4a); unsent chat text goes with the screen (5a). The contact address is a named, empty place (`CONTACT_ADDRESS`) for S2b.

## Checks
- Full mobile run at `054c3a05`: 220 suites, 3,273 passed, 10 todo. Typecheck of the app and `eslint .` clean.
- New tests red first (S2a: 44 failed without the change; S2a2: the screen did not exist). One planted fault for each promise: 19 in S2a and 11 in S2a2, all red.
- Not run: `scripts/check.sh`, `test:m1` for the other workspaces, `test:e2e`, a container, a phone, an emulator, a real screen reader, the largest type, the date's format on Hermes.

## What the tests do not show
- The call: that the controller is destroyed before the caller hears anything, the same way as at a 401. Microphone and room are not observed again.
- A practice request in flight: only that the practice object is closed and no new one is made.
- A chat with typed text: only that `SignedInApp` is no longer drawn.
- Waiting reports: tested at the box, not through a mounted panel.

## Limits
- A ban always says "because it broke our rules", also where the reason is `adults_only` (the brief's one sentence for a ban).
- An ordinary network drop of an open socket also asks for the status once.
- Nobody may be suspended until this is on main (D-491).

## Size
S2a: 488 added, 14 removed, about 310 of the added lines tests. S2a2: 211 added, 12 removed, about 130 tests. S9d points: small, not counted.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
