# #201 (T-039 S3, Android bridges): fix pass 1

Branch `agent/T-039-s3-android-bridges`, start from head `4e4932720e33587ce9bc2f4d6d41d8c593ee5644`. New commits only.
Findings with evidence: `data/reviews/pr201-opus-r1.json`; probes: `ship/reports/review-artifacts/T-039/pr201-opus-r1/` (both in the main checkout). The reviewer found the bridge code safe and failed the PR for its tests (445).

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## Fix
1. **445 (MAJOR): the test of the only gate proves nothing today.** Let the mocked native layer say yes: permission granted, one track, a filled output list. Then: development on Android gets the real parts (the control, which must reach the mocks), and release (`__DEV__` false), staging, production, a null environment and iOS each get the unavailable parts AND touch no mock at all. Start from `gate.probe.test.ts`; it was never run, so check it yourself. It must turn red for each of N01 to N04 and N06 in `mutate.py`.
2. **441: one last look.** When the time is over, read the list once more, with its own short limit (a named constant, about 250 ms), before answering "not applied". The same for stop. Time that passed while the app was paused must not turn a running session into a failed one.
3. **442: nothing was started.** Remember whether `startAudioSession` was called since the last confirmed stop. If not, `stop` may confirm "stopped" without a filled list. If it was called and is not confirmed, everything stays as it is (fail closed). A `configureAudio` that times out and answers later must not count as a start.
4. **444: a second stop really stops.** Return early only when the raw track is no longer live. Listeners are told once.
5. **446: tests** for the listed lines: `ended` and `unmute`; the notice after stop and setEnabled; a stop that throws while other tracks still must be stopped; a permission request that throws; a failed `configureAudio` never reaches `startAudioSession`; `sessionActive` after a confirmed stop; the 2 seconds; two audio tracks; one video track alone.
6. **447: words in `audioQueue.ts`.** Put the old sentence back for shipped builds (the acknowledgement comes from inside the native operation; a timer or a bare JS promise is never a barrier) and add the development exception of D-272 after it.
7. **448, 449: comments and PR text.** A reload of the JS during a call needs a force-stop of the app. `nativeMuted`, `mute`, `unmute` and `ended` never come from native code for the microphone on Android, so the phone test takes the microphone's state from `dumpsys` only.

**Not in this pass:** 443 (which output follows when the speaker is switched off) belongs to S5. Add only one line at `setRoute` that says so.

## Rules
- Tests first, red for the right reason, in their own commit. No sleeps; use the fake clock. No older assertion is weakened.
- Nothing outside the files #201 already touches.
- Run the reviewer's `mutate.py` on a copy, a few side by side, and list in the PR text which mutants survive and why each is harmless.
- Typecheck, lint and one Jest process may run at the same time, `releaseBundle.test.ts` included; then `bash scripts/check.sh`, on its own.
- PR text through a file; add the reviewer's eight measurements for the phone test. Push WIP at least every 30 minutes. Finish with a message: head, results, open points.
- Never delete files (own scratch only with `agent-scratch-clean`). A command blocked by dcg is reported with its code; a blocked git command is reported and you WAIT. No `git fetch`. Nobody pushes to `main`.
