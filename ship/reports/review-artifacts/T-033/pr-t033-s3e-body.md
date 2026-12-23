# T-033 S3e: a block or a report that failed reaches the person (D-351)

Stacked on S3d (`9449668d`). Closes F-T-033-541 and F-T-033-542. No server, `packages/shared/**` or package change.

## Problem

Somebody blocks a person, leaves the screen, and the request fails. Nobody is told, and they believe the person is
blocked. The same with a report.

## Rounds and passes

| step | head | result |
| --- | --- | --- |
| slice built | `70003b7f` | review round 1, fresh Opus: FAIL (581, 582 MAJOR; 583 to 590 MINOR) |
| fix pass 1 | `6e48b50a` | review round 2, fresh Opus: FAIL (621 MAJOR; 622 to 624 MINOR) |
| fix pass 2, the last one (D-355) | `a37a6c4d` | a fresh Opus and a fresh Astra check follow |

588 is the server's and is in the backlog.

## What the person gets

- A failed block or report is told on its own screen. If that screen can no longer say it, a box on whatever screen is
  there says it, with "Try again" and "Close". The newest person is shown, with "and N more". One person has one box.
- **One rule for a failure that a screen says (621):** it counts as read only once the person does something with it:
  tries again, leaves the screen (Back, or another tab), or presses "Close" on the ended call. A screen that goes away
  without that (built again) hands it to the box. For block and report, from chat, profile and call.
- **The words are true in every case:** "NAME may not be blocked. Try again.", "Your report about NAME may not have been
  sent. Try again.", and on a screen "This person may not be blocked. Please try again." Without a known handle: "this
  person", never an id.
- The server's own `block.applied` counts as success, also on the screen that asked, when it comes before the error (622).
- **30 seconds (623):** a block or a report without an answer counts as failed, like a lost connection. The app stops
  waiting; the request is not cancelled, so a late answer still counts and takes the failure away. No other request has
  this limit.
- **On a call:** the session holds a failed block, so the ended call says it also after the screen is built again, and
  the box takes over if another call replaces it. Another person's call gets its own Report and Block: no open form and no
  message about the first person (624).
- "Close" while a new try runs means "tell me if it fails again". A later, equal report that fails is told again.
- A late success of a block leaves only the screen of that person, not whatever chat is open.
- "Try again" on a block goes through the call controller, so a running call with that person stops first.
- The box takes at most a third of the height and scrolls inside. On the call screen it comes after Report and Block.
- Memory only: nothing on the phone's storage, nothing in a log, nothing sent again by itself. Emptied when a sign-out
  drain starts and when a sign-in ends.

## Not in this slice, and needed before they are switched on

**"Calls off"** (`SettingsScreen`, not mounted) and **the consent switch** (not mounted) also lose a failure when their
screen is left. **iOS** has no live region, so the box needs its own announcement there.

## Known edges

- **If Android ends the whole app, nothing is left:** neither the screen nor the box, because both are memory only.
- **A report can be stored twice** by "Try again" after a lost or late answer (588).
- A report failure that a chat or call is saying, followed by a block that succeeds (the screen closes), appears in the
  box: the person did nothing with the report.
- After 30 seconds a report screen says what it says for a lost connection ("Can't reach Yaarian…"); the box says "may
  not".
- After a second failed block on an ended call, the same sentence stands twice (the call's note and the panel's).
- A held box stays until the person acts, also when a screen then says the same again.
- If `block.applied` arrives after a chat has said "may not be blocked", the message goes away and nothing replaces it.
- A chat or profile beneath an incoming call still counts as there: its message is seen after the call.
- A "Try again" that fails gives no new message; the box stays and the button is enabled again.

## Tests

- Reproductions are committed first and red: the first reviewer's (`t033-s3e-opus-r1.test.ts`, 8 of 17 red at
  `70003b7f`), and for round 2 the reviewer's 623 test with my own for 621, 622 and 624 (9 red at `6e48b50a`).
- **Not committed, because they need `test-renderer`, which is not a declared package:** both reviewers' whole-app tests
  with real React (round 2: 621 on chat and profile, 622, 624, a chat beneath a call, the call cases). Run from a scratch
  folder at `a37a6c4d`: 19 of 19 pass (5 of round 1, with "block Sam" changed to the new words; 14 of round 2 unchanged).
- Three lines of the first reviewer's file were changed in fix pass 1: two quoted old words; one used `not.toMatch` on a
  cleared message, which Jest refuses for `null`.
- 29 rules of fix pass 2 broken on purpose, one at a time: each turned a test red.
- Typecheck, lint, mobile tests (147 suites, 1988 passed, 10 todo) and `bash scripts/check.sh` pass.

## Try on a phone (nothing here was)

- With "Don't keep activities" on: block or report with no network, switch away and back, from chat, profile and call.
- A stalled network: the message after 30 seconds, and a late answer taking it away.
- Back and the tabs: no box after leaving a shown failure by hand. The phone's own Back button or gesture, which the app
  does not handle.
- A small screen with large letters: the call screen with the report panel open and the box. The box keeps a smallest
  height of 96, so on a full screen its lower end can be below the edge.
- The box above the keyboard in a chat and next to the navigation bar; whether the empty box leaves a gap.

## Size

Fix pass 2: about 490 changed lines (196 app, 271 tests, 22 docs). The whole slice: about 1820, far over the 400 of
`PROJECT.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
