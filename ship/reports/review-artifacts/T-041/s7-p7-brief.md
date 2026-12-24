# T-041 S7 P7: the layer, the waiting screen, spoken texts (still behind the switch)

Yaarian is a friends-first calling app. The asker's runtime exists (P4, branch `agent/T-041-s7-p4c-wiring`, 84e4263d; its review runs at the moment). This slice gives it its first screen: sending, waiting, "not sent", the ending. Behind `PRACTICE_SCREENS_ENABLED = false`: with it off nothing is drawn.

**Read:** the plan `t041-s7-screens-design.md`: sections 1.1, 3 ("What lies on top of what", "New"), **4 whole**, 6 row P7, 6.1 rows P7, 10; the texts `pr-t041-s7-p4a-body.md` to `-p4c-body.md` (the door and the snapshot); D-469 (12a), D-477 (14a), D-478; F-T-033-704 and F-T-041-784 in `data/reviews/`. In the code: `SignedInApp.tsx`, `ui/` (`Underneath`, `SafetyPanel`, `ReportPanel`, the call screen), `viewmodel/callUi.ts`, `surface.test.ts`.

**Your folder** stays. **Branch:** new `agent/T-041-s7-p7-layer-and-waiting` from `84e4263d`.

1. `viewmodel/practiceTexts.ts`: all texts of section 4 that this slice needs, word for word, nowhere else. The user's two sentences exactly.
2. `ui/PracticeLayer.tsx`, in both returns of `SignedInApp` with a fixed key; order: call screen, "Connecting", card (later), waiting or ending, the app.
3. `ui/PracticeWait.tsx`: sending, waiting, no network, not sent ("Try again", "Close"), ending ("Close"), `refused` with its texts, "You already have an open request." ("Cancel it", "Close"). No countdown, no bar. Android's back button = "Cancel" or "Close", never a silent way out.
4. **The row of tabs moves inside `Underneath`**, which also covers for the practice screens: nothing under a full screen can be reached by a screen reader or a finger. This also changes a friend's call (F-T-033-704, wanted): name it in the text.
5. `useSpoken(text)`: Android by the live region, iOS by `announceForAccessibilityWithOptions`, each text once, not at each drawing; used here and in the call's screen (F-T-041-784).
6. Large type: everything scrolls, the buttons stay visible, at least 48 high.

About 350 lines; past 400 stop and show me the cut (I expect: 4 and 5 for the existing screens first, the new screen second). Decide BEFORE you write the tests. Tests: rows P7 in 6.1, one deliberate fault for each promise; friends' call tests unchanged except for the row of tabs. The other three switches are not touched.
Collect open cases while reading, then stop once with options and your recommendation. Checks, commands (short single steps; **no heredoc, no `awk` or `sed`**, no variable in a redirect, no load), text (`data/pr-t041-s7-p7-body.md`) and finish as before; the full app run once at the end.
