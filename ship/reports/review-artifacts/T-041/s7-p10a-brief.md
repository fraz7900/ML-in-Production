# T-041 S7 P10a: the microphone is asked for before a request or a yes goes out (still behind the switch)

If the phone's question about the microphone came only after joining, the other person would have said yes in vain. So the first "Ask" and the first "Yes" ask for it first.

**Read:** the plan `t041-s7-screens-design.md` sections **1.4**, 1.1 (row "Microphone"), 1.2, 4, 6 row P10, 6.1 row P10, 8 (point 3), 10; the named place in P8 (`pr-t041-s7-p8-body.md`); how capture and its permission work today: `calls/androidCapture.ts`, `calls/captureConfig.ts`, `calls/nativeBridges.ts`, `calls/liveKitMedia.ts`, the switch `NATIVE_CAPTURE_ENABLED`, `docs` of the app about it; `pr-t041-s7-p9a-body.md`, `-p6a2-body.md`.

**Branch:** new `agent/T-041-s7-p10a-microphone-first` from `afc2f279` (P8), same folder. Keep out of `SignedInApp.tsx`, `ui/kit.tsx`, `ui/CallLayer.tsx`, `ui/CallOverlay.tsx` (P7b is being built).

1. One small function "may I use the microphone" for both sides: already allowed: at once; not yet asked: the phone's question, once at a time; denied: no. Never while the app is in the background; an answer that never comes counts as no after a limit that you choose with a reason.
2. **Ask:** denied means that nothing is sent, the choices stay, and "To talk, Yaarian needs your microphone. You can allow it in your phone's settings." is shown on the profile. Allowed: the ask goes out as before.
3. **Yes:** denied means that no yes is given and the card stays, with the same sentence on it. While the phone's question is up, the request may end: then the card goes as the server says, and a permission given late sends no yes. The tap counts for the request it was made for.
4. While capture is switched off (`NATIVE_CAPTURE_ENABLED = false`), every platform answers "denied" today: say in the text what that means for a trial, and change no switch. Friends' calls keep asking where they ask today.
5. Tests: row P10 in 6.1 (microphone part), one deliberate fault for each promise, with a stand-in for the phone's question.

Report and block from the card (P10b) come after P7b. About 200 lines, past 300 tell me; count before you write the last tests. Checks, commands, text (`data/pr-t041-s7-p10a-body.md`) and finish as before; the full app run once. Open cases: collect while reading, then stop once with options and your recommendation. The repository is public: no personal or device details in commits and texts.
