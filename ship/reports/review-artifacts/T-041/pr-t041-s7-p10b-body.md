# T-041 S7 P10b: report and block from the card (still behind the switch)

Branch `agent/T-041-s7-p10b-report-block`, from `f1bfa0c6` (P11), with the merges of `cf308ab5` (P10a) and `1cb09e69` (P5a3), head `6edba0a5`. The practice screens stay switched off.

## What this brings for users
- "Report or block" on the card of a request now works. It opens the report and block controls of a profile, with the person's name (or "Someone") and "Close". Neither "Yes" nor "Not now" can be hit while it is open.
- **Block:** the card goes at the tap, before the server answers, with no text about the request. The panel closes itself when the server says yes. A refusal is said on the panel, moves to the box for failed requests on "Close", and the card may come back with a later word of the server.
- **Report:** as from a profile; the card is there again after "Close".
- The request may end while the panel is open: the panel stays, the report still goes out, and no dead card comes back.
- Another request waits until the panel is closed.

## Changes
- New `ui/PracticeReport.tsx`: the profile's `SafetyPanel` (context `profile`) on the whole screen.
- `ui/PracticeLayer.tsx` draws it in the card's place. Android's back button closes it. Under a call's screen it is out of reach and silent.
- `ui/Underneath.tsx`: with the panel open, the app below is not drawn and is out of reach of screen reader and keyboard, as under the waiting screen.
- `SignedInApp.tsx` holds which panel is open; it does not outlive its session.
- One P8b test got a stand-in for the microphone question, which P10a puts before every request.
- Friends' panels are not changed.

## Tests and faults
- New `t041-s7-p10b.test.ts` (11 tests), through the app's own wiring with the real runtimes and a stand-in server.
- 16 deliberate faults, one at a time, each turns a test red.

## Results
- App: 204 suites, 2970 passed, 10 todo.
- `tsc`, `eslint`, `scripts/check.sh`: pass.

## Limits
- A profile open under the card shares the panel's `profile` place in the box for failed requests. If both show a failed block or report, closing this panel also moves the profile's failure into the box: it shows twice, nothing is lost.
- A profile or chat of the blocked person that lies open underneath stays open, as after a block from another phone.
- While the panel is open the card is taken down; after "Close" it is read aloud again and its 1 s guard starts anew.
- Nothing was tried on a device: layout, large type and screen reader order are untested there.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
