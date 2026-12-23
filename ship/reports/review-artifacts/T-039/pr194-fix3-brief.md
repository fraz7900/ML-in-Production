# #194 (T-039 S2, call room): last narrow pass

STATUS: FINAL (D-296). Fresh Opus: PASS with F-T-039-181 to 185 (MINOR); fresh Astra: FAIL with 101 and 201 (MAJOR), 202 and 203 (MINOR). 181 is the same gap as 101. This is the last pass.

Branch `agent/T-039-s2-media-room`, start from head `1ea078a804419749caeedd1a826cc3e5b66c2e99`. New commits only, no amend, no force-push.
Read first: `docs/project-map.md` (the calls part), then this file, then `ship/reports/review-artifacts/T-039/pr194-astra-r2/delta.test.ts` in the main checkout (the reviewer's probes; they fail today where a finding is open).

Read-back first: answer the five lines (goal; larger feature; what must not be touched; what depends on it; what you do not know) and STOP until you get an answer.

## Scope
Only `projects/yaarian/apps/mobile/src/calls/sdkMediaRoom.ts`, `sdkPublication.ts`, their tests, and `test-support/sdkRoomHarness.ts` if a probe needs it. Not `liveKitMedia.ts`, `packages/shared`, any package, or `NATIVE_CAPTURE_ENABLED`. No existing assertion is weakened or removed.

## 1. F-T-039-101 (MAJOR): a server unmute already under way can still switch the microphone on
The gate on `local.unmute` is checked at entry. The SDK then waits for its own mute lock (`LocalAudioTrack.ts:76-94`), and enables the raw track afterwards (`LocalTrack.ts:483-485`). If the user mutes, or the call closes, during that wait, the track is still enabled.

Put the check where the track is really switched on:
- After the track is claimed and BEFORE `publishTrack`, override `enabled` on this one raw `MediaStreamTrack` object with `Object.defineProperty`. Reading goes to the original getter. Writing `false` always passes. Writing `true` passes only when the user does not want to be muted and the room is not closed; otherwise nothing is written. Call the original getter and setter found on the prototype chain with the raw track as `this`.
- If no getter/setter pair is found, fail closed: stop the track and throw `capture_unavailable`.
- The "user wants mute" value must live where both this gate and the publication see it: one small object made in `publishAudio` and passed to `createSdkPublication`.
- `setMuted(true)` sets the value and switches the raw track off at once, then awaits `local.mute()`. `setMuted(false)` clears the value, then calls `local.unmute()` unless closed.
- Keep the `local.unmute` gate and the `unmuted` listener as further nets. After everything has settled the SDK must also report muted, so that `publication.muted` stays true to the track.
- Check in the installed SDK, and write down with file and line, that it uses this same raw object for its whole life here (a track supplied by the app is not restarted or replaced). If that is not so, STOP and report.

Tests: user mute and close, each during the wait; the same through the session (`createLiveKitMedia`); normal server mute and unmute; normal user mute and unmute; quick mute-unmute-mute; `local.mute()` rejecting, after which the raw track is off, and a later unmute by the user works.

## 2. F-T-039-201 (MAJOR): a revoked publish must say `publish_revoked`
Once the server has withdrawn the pending publish, the result is `publish_revoked`, also when the SDK then rejects or the 8 seconds run out. If the timer fired first, it stays `publish_failed`, even if our own clean-up then causes an unpublish event. The SDK's own error text never comes through.

## 3. F-T-039-202 (MINOR): a throw during set-up skips the clean-up
Put the gate from point 1, `engine.on`, `publishTrack` and the timer inside the guarded part. A throw from any of them stops the track, disconnects, removes the listener, cancels the timer and gives `publish_failed`.

## 4. F-T-039-203 (MINOR): test gaps
Take the probes over into the repo's tests in the first commit, failing where a finding is open:
- shutdown is asserted BEFORE the held negotiation is released; afterwards the number of publications is 0;
- a second publish of the same track while the first is pending does not stop the first one's track;
- the two checks after `getRTCStatsReport` (still the current track; still in the publication list) each have a test that fails without it.

- F-T-039-182: an answer at 7.9 s keeps the call; the old timer fired after a success does nothing; an answer at 8.1 s is fully shut down and cleaned up.
- F-T-039-183: the rules a, b and c of that finding (server unpublish during the publish stops at once; a refused duplicate leaves the owner alone; a late answer is cleaned up) each have a failing test when removed. Rule d (closed room) is now covered by point 1.
The Opus probes are in `ship/reports/review-artifacts/T-039/pr194-opus-r3/` (`break.probe.test.ts`, `timing.probe.test.ts`).

## 5. F-T-039-184 (MINOR): comment at `sdkMediaRoom.ts:12`
Name both reasons why the SDK's `Room` does not fit the type: `Track.Source`, and `unpublishTrack` taking the SDK's own `LocalTrack`.

F-T-039-185 (8 seconds on a slow network) is NOT part of this pass: change nothing about the limit or the text shown.

## Proof for the tests
Remove, one at a time in a scratch copy, each line these tests protect, and list in the PR text which test fails for it.

## Finish
Run at the same time: `npm run typecheck`, `npm run lint`, the mobile call tests. Then `bash scripts/check.sh`. Push, update the PR text, report the head and the results. No finish without a message to me.
- Never delete files. A command blocked by dcg is reported with its code; a blocked git command is not replaced by anything else. No `git fetch`. Nobody pushes to `main`.
