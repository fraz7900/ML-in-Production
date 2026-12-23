# T-033 S3e: a block or a report that failed reaches the person (D-351)

Stacked on S3d (`9449668d`). Closes F-T-033-541 and F-T-033-542; fix pass 1 takes F-T-033-581 to 587, 589 and 590.
No server, `packages/shared/**` or package change.

## Problem

Somebody blocks a person, leaves the screen, and the request fails. Nobody is told, and they believe the person is
blocked. The same with a report.

## What changes

- A new box belongs to the signed-in session (`viewmodel/safetyOutbox.ts`, owned by the session scope). A failed block or
  report is kept there only if its screen can no longer say so. While its own screen is shown, it is said there.
- **The words are true in every case (581, 587).** The answer can be lost, or be a 503, after the server has stored the
  request. So the box says "NAME may not be blocked. Try again." and "Your report about NAME may not have been sent. Try
  again.", and the screens say "This person may not be blocked. Please try again." The server's own `block.applied` counts
  as success, also when it arrives before the failure. Without a known handle it says "this person"; never an id.
- **A block on a call stays with the session (582).** The ended call says the failure, also after the screen is built
  again. If another call replaces it before the person presses "Close", the box takes over. "Close" means it was read.
- One layer (`ui/SafetyNotices.tsx`) shows the box on whatever screen is there, with "Try again" and "Close". The newest
  person is shown, with "and N more". One person has one box, and "Try again" sends each held request once.
- "Close" while a new try runs means "tell me if it fails again": the box comes back (584).
- A success removes the box, and any older failure text on an open screen goes too (585). A later, equal report that fails
  is told again (583).
- A late success of a block leaves only the screen of that person, not whatever chat is open (586). A block made on a call
  closes no chat, as before.
- "Try again" on a block goes through the call controller, so a running call with that person stops first.
- The box takes at most a third of the height and scrolls inside. On the call screen it now comes after Report and Block,
  so it pushes neither "End call" nor "Send report" away (590).
- Memory only: nothing on the phone's storage, nothing in a log, nothing sent again by itself. Emptied when a sign-out
  drain starts and when a sign-in ends.

## Not in this slice, and needed before they are switched on

**"Calls off"** (`SettingsScreen`, not mounted) and **the consent switch** (not mounted) also lose a failure when their
screen is left. **iOS** has no live region, so the box needs its own announcement there.

## Known edges

- **A report whose answer was lost is stored twice by "Try again"** (588). The server has no key to recognise it; backlog.
- A held box stays until the person acts. If they then try again from a screen and that fails there too, they see the
  screen's message and the box.
- A chat or profile failure that its screen has shown is not repeated in the box after the person leaves it.
- If `block.applied` arrives after a chat has already said "may not be blocked", the message goes away and nothing replaces
  it; the friends are read again.
- A chat or profile that is hidden beneath an incoming call still counts as shown.
- A "Try again" that fails gives no new message; the box stays and the button is enabled again.

## Tests

- The reviewer's reproductions are committed first, red (`__tests__/t033-s3e-opus-r1.test.ts`, 8 of 17 red at
  `70003b7f`).
- **Three lines of that file were changed afterwards.** Two preconditions quoted the old words that 587 replaces. One
  used `not.toMatch` on a message that is now cleared, which Jest refuses for `null`; `?? ""` was added.
- In the slice's own test file, the lines that quoted the old words now quote the new ones, and tests were added for what
  the reproductions do not hold.
- The reviewer's whole-app tests (real React) are **not committed**: they need `test-renderer`, which is not declared.
  Run from a scratch folder: 3 of 5 red before, 5 of 5 pass now, with "block Sam" changed to "Sam may not be blocked".
- 56 rules broken on purpose: 55 turned an S3e test red; the last one (a successful block clears the call's message) is
  held by three older call tests.
- Typecheck, lint, mobile tests (146 suites, 1960 passed, 10 todo) and `bash scripts/check.sh` pass.

## Try on a phone (nothing here was)

- A small screen with large letters: the call screen with the report panel open and the box. The box keeps a smallest
  height of 96, so on a full screen its lower end can be below the edge.
- The box above the keyboard in a chat, and next to the phone's own navigation bar.
- Whether the empty box leaves a gap when there is nothing to say.

## Size

This fix pass: about 740 changed lines (255 app, 477 tests, 12 docs). The whole slice: about 1440, far over the 400 of
`PROJECT.md`.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
