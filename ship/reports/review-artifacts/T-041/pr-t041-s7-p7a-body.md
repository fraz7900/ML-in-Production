## T-041 S7 P7a: nothing under a full screen is reached, the call's screen speaks on iOS

**What this brings for users** (not behind a switch; it changes today's app)
- During a call, a screen reader and a finger no longer reach the tabs or the banners behind the call's screen (F-T-033-704).
- On iOS, a screen reader now says each new status of the call's screen ("… is calling you", "Connecting…", "The call ended."). Before, it heard no change (F-T-041-784).
- The app's common button is at least 48 high. Not changed: the older chips (languages, interests, the sentences of a friend request, the reasons of a report, the choices at profile setup), a friend's row and a found person's row (F-T-041-2526).

**Screens whose look changes** (buttons a few points taller)
- Registration, profile setup and the waiting screens ("Loading…", "Try again", "Sign out on this phone").
- The row of tabs.
- Find friends and the profile opened from it; Requests; Settings.
- A chat, where the "Report message" link under each of the other person's messages gets taller too, so messages stand a little further apart.
- "Back" at the top of screens.
- The call's screen, the Report and Block panel, and the box for a failed block or report.

Nothing else moves: the banners and the tabs are drawn where they were.

**What changes in the code**
- `SignedInApp`: the banners and the row of tabs lie inside `Underneath`.
- New `ui/useSpoken.ts`: `useSpoken(text, number?)`. With a number, each new number is said, also with the same words; without one, each new text. Only iOS; Android reads the live region.
- `CallLayer` uses it for the call's status, not for the small note under it.
- `ui/kit.tsx`: `minHeight: 48` for buttons.

**Tests and faults:** new `t041-s7-p7a.test.ts`; one deliberate fault for each promise, each turns a test red. One friend-call test file, `t033-s3f-front`, got one line: it records every iOS announcement to check the Block panel's words, so it now leaves the call's status out. No assertion changed.

**Results:** app tests 180 suites passed (10 todo); typecheck, lint and `scripts/check.sh` pass.

**Limits:** not tried on a phone or with a real screen reader. The order in which iOS says the call's status and the Block panel's warning is not tested together.

**What P7b keeps:** the practice screen's "Connecting…" must not be said a second time when the call's screen takes over; P7a's helper does not do that by itself.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
