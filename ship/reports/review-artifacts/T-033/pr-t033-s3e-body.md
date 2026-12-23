# T-033 S3e: a block or a report that failed reaches the person (D-351)

Stacked on S3d (`9449668d`). Closes F-T-033-541 and F-T-033-542. No server, `packages/shared/**` or package change.

## Problem

Somebody blocks a person, leaves the screen, and the request fails. Nobody is told, and they believe the person is
blocked. The same with a report.

## Rounds and passes

| step | head |
| --- | --- |
| slice built | `70003b7f` |
| fix pass 1 | `6e48b50a` |
| fix pass 2 (D-355) | `a37a6c4d` |
| last small correction (D-360) | `4ab81c1e` |
| fix pass 4 (D-370) | `ef354c3e` |

588 is the server's and is in the backlog.

## What the person gets

- A failed block or report is told on its own screen. If that screen can no longer say it, a box on whatever screen is
  there says it, with "Try again" and "Close". The newest person is shown, with "and N more". One person has one box.
- **One rule for a failure that a screen says (621, 641):** it counts as read only once the person does something with
  it: tries again, sends a new report about the same message or call from that screen (642, 661), or presses "Close" on the ended call.
  **Going back is not reading (D-360):** leaving a chat or a profile, also by another tab, hands it to the box, and so
  does a screen that is built again. Somebody who had already read it sees it once more. For block and report, from chat,
  profile and call.
- **The words claim neither outcome (645):** "We don't know if NAME is blocked. Try again.", "Your report about NAME may
  not have been sent. Try again.", and on a screen "We don't know if this person is blocked. Please try again." Without a
  known handle: "this person", never an id.
- The server's own `block.applied` counts as success, also on the screen that asked, when it comes before the error (622).
- **30 seconds (623):** a block or a report without an answer counts as failed, like a lost connection. The app stops
  waiting; the request is not cancelled, so a late answer still counts and takes the failure away. A late success of a
  block also closes the chat with that person and reads the friends again (643). No other request has this limit.
- **On a call:** the session holds a failed block, so the ended call says it also after the screen is built again, and
  the box takes over if another call replaces it. Another person's call gets its own Report and Block: no open form and no
  message about the first person (624).
- "Close" while a new try runs means "tell me if it fails again". A later, equal report that fails is told again.
- A late success of a block leaves only the screen of that person, not whatever chat is open.
- "Try again" on a block goes through the call controller, so a running call with that person stops first.
- The box takes at most a third of the height and scrolls inside. On the call screen it comes after Report and Block.
- Memory only: nothing on the phone's storage, nothing in a log, nothing sent again by itself. Emptied when a sign-out
  drain starts and when a sign-in ends.

## Open before calls are switched on

- "Close" on an ended call also counts as reading a report's failure that stands at the bottom of a call screen which
  does not scroll, so the person may not have seen it. Calls are switched off today.
- If the same person calls a second time, "Close" on the second call also forgets a failed report about the first call
  (F-T-033-681).

## Not in this slice, and needed before they are switched on

**"Calls off"** (`SettingsScreen`, not mounted) and **the consent switch** (not mounted) also lose a failure when their
screen is left. **iOS** has no live region, so the box needs its own announcement there.

## Known edges

- **If Android ends the whole app, nothing is left:** neither the screen nor the box, because both are memory only.
- **A report can be stored twice** by "Try again" after a lost or late answer (588).
- A report failure that a chat or call is saying, followed by a block that succeeds (the screen closes), appears in the
  box: the person did nothing with the report.
- After 30 seconds a report screen says what it says for a lost connection ("Can't reach Yaarian…"); the box says "may
  not have been sent" or "We don't know…".
- After a second failed block on an ended call, the same sentence stands twice (the call's note and the panel's).
- A held box stays until the person acts, also when a screen then says the same again.
- If `block.applied` arrives after a chat has said "We don't know…", the message goes away and nothing replaces it.
- A chat or profile beneath an incoming call still counts as there: its message is seen after the call.
- A "Try again" that fails gives no new message; the box stays and the button is enabled again.
- After going back and opening the chat again, the box still doubts a report that was since sent with another reason (662); the same if both were sent one right after the other (682).
- The box can come back once after "Close" if the chat says the same failure (663).

## Tests

- Reproductions are committed first and red: the first reviewer's (`t033-s3e-opus-r1.test.ts`, 8 of 17 red at
  `70003b7f`), for round 2 the reviewer's 623 test with my own for 621, 622 and 624 (9 red at `6e48b50a`), and for the
  last correction 641 (three cases), 642 and 643 (at `a37a6c4d`; the 644 test was green there, it was only missing). In the red commit `e9824977` the 642 test presses a chip that does
  not exist, so it fails there for the wrong reason; `4ab81c1e` corrects the label, and the corrected test was run red
  against the old code. The tests for two messages and two calls (661) are red at `3f2ce5f6` and green at `ef354c3e`.
- **Three tests turned round by D-360** (`t033-s3e-safety-notice.test.ts`): "Back on the chat", "Back on a profile" and
  "another tab: the profile is left". Old rule: leaving by Back or another tab counted as reading, so no box followed.
  New rule: going back is not reading, so the box says it.
- Changed for the new words only (645): the quoted texts in two test files. One negative pattern in the 622 test also
  got "don't know", so that it still catches a block claim.
- **Not committed, because they need `test-renderer`, which is not a declared package:** the three reviewers' whole-app
  tests with real React, run from a scratch folder at `4ab81c1e`. Rounds 1 and 2: 19 of 19 pass (only the quoted words
  changed). Round 3: 13 of 14; the one that fails ("the plain case") expects no word after Back, the rule D-360 replaced.
- Each of 641 to 645 broken on purpose (for 641 each of the three places, for 645 box and screen): each turned a test red.
- Typecheck, lint, mobile tests (147 suites, 1999 passed, 10 todo) and `bash scripts/check.sh` pass.

## Try on a phone (nothing here was)

- With "Don't keep activities" on: block or report with no network, switch away and back, from chat, profile and call.
- A stalled network: the message after 30 seconds, and a late answer taking it away.
- Back and the tabs after a shown failure: the box says it once more, until "Close", "Try again" or a success. The
  phone's own Back button or gesture, which the app does not handle.
- A small screen with large letters: the call screen with the report panel open and the box. The box keeps a smallest
  height of 96, so on a full screen its lower end can be below the edge.
- The box above the keyboard in a chat and next to the navigation bar; whether the empty box leaves a gap.

## Size

Last correction: 92 lines added and 5 removed, 88 of them tests. The whole slice: 1923 added and 55 removed, far
over the 400 of `PROJECT.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
