# T-033 S3e: a block or a report that failed reaches the person (D-351)

Stacked on S3d (`9449668d`). Closes F-T-033-541 and F-T-033-542. No server, `packages/shared/**` or package change.

## Problem

Somebody blocks a person, leaves the screen, and the request fails. Nobody is told, and they believe the person is
blocked. The same with a report.

## What changes

- A new box belongs to the signed-in session (`viewmodel/safetyOutbox.ts`, owned by the session scope). A failed block or
  report is kept there only if its screen can no longer say so: the panel is gone or now shows somebody else, or, for a
  block on a call, the ended call was closed or replaced. While its own screen is shown, it looks as it did.
- One layer (`ui/SafetyNotices.tsx`) shows it on whatever screen is there, including the set-up screens and, after the
  call's buttons, the call screen: "Couldn't block NAME. Try again." or "Couldn't send your report about NAME. Try
  again.", with "Try again" and "Close". The newest person is shown, with "and N more". Without a known handle it says
  "this person"; an id is never shown.
- One person has one box. "Try again" sends each held request about them once; it cannot be pressed twice while it runs.
  A success removes it without a word, and so does a later success of the same request from a screen.
- "Try again" on a block goes through the call controller, so a running call with that person stops first. A success does
  on an open screen of that person what a successful block does there today (the chat is left), and the friends are read
  again.
- Memory only: nothing on the phone's storage, nothing in a log, nothing sent again by itself. It is emptied when a
  sign-out drain starts and when a sign-in ends; a late answer is ignored. A request already under way still goes out.
  Today's screens send no free text with a report; if one ever does, the box drops it once it is sent.
- Android reads the text once through a polite live region. **iOS has none and needs its own announcement later.**

## Not in this slice, and needed before they are switched on

**"Calls off"** (`SettingsScreen`, not mounted) and **the consent switch** (not mounted) also lose a failure when their
screen is left. Each needs the same treatment before it is switched on. Noted in `docs/client-sync.md` section 1.

## Known edges

- A held box stays until the person acts. If they then try again from a screen and that fails there too, they see the
  screen's message and the box.
- A chat or profile that is hidden beneath an incoming call still counts as shown: its message is there after the call.
- A "Try again" that fails gives no new message; the box stays and the button is enabled again.
- Nothing shows that a first request is still running (the reviewer suggested it; it is not in the brief).

## Tests

- New file `__tests__/t033-s3e-safety-notice.test.ts`, including the two tests of 542 (the drain one taken over from the
  S3d reviewer's probe D1). No existing test was changed.
- The tests were written before the code but not run before it, so there is no recorded red run. Instead, each rule was
  broken on purpose, one at a time: 39 of 39 breakages turned a test red. Separately, the taken-over drain test turns red
  when every 401 counts as our server's.
- Typecheck, lint, mobile tests (145 suites, 1929 passed, 10 todo) and `bash scripts/check.sh` pass.
- Not tried on a phone: where the box sits, and how much room is left on a small call screen, are untested.

## Size

860 changed lines: about 330 in the app, 524 of tests, 7 of docs. That is well over "about 300 with tests" and over the
400 of `PROJECT.md`. The wiring through six screens and layers, and a test for each hand-over, make most of it.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
