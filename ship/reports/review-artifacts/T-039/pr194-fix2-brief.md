# #194 (T-039 S2), fix pass after Astra's round 1

Branch `agent/T-039-s2-media-room`, from `7e33cb3d`. Findings: `ship/reviews/` record of T-039 with verdict FAIL at `7e33cb3d`, and
`pr194-astra-r1/` in this folder (reproductions). Only `src/calls/sdkMediaRoom.ts`, `src/calls/sdkPublication.ts`, `src/calls/liveKitStats.ts`, their tests, the test
harness and `docs/call-lifecycle.md`. The microphone stays off for users.

The rule behind all of it: **our wrapper, not the SDK, decides when the microphone may be open, and every doubt ends in stop first, then disconnect.**

First commit the reproductions as failing tests: `pr194AstraR1.test.ts` (101, 102, 105, 106), `astraOwnership.test.ts` (103, 104), `astraCoverage.test.ts` (110). Do not weaken them.

1. **F-T-039-101, a server unmute opens the microphone for a moment.** The SDK sets the raw track to enabled before it tells us. Replace `unmute` on this one
   SDK track object, right after the publish: it does nothing while the user's own mute is on or the room is closed, and else calls the original. The
   SDK's own unmute path goes through that method (`LocalTrackPublication` to `track.unmute()`): show file and line. `setMuted(false)` clears the
   user's mute first. The `unmuted` listener may stay as a second net. The test checks the whole native sequence, not only the end.
2. **F-T-039-102, an old statistics answer counts as proof.** After the await, answer null unless the room is open, this track is still the current one, AND it is
   still in the list of publications. A server unpublish also clears the current track.
3. **F-T-039-105, a server unpublish during the publish is lost.** The SDK drops the event because it does not know the publication yet. While a publish is
   pending, listen on the room's engine for `localTrackUnpublished`; any such event revokes the publish (stop, disconnect, `publish_revoked`). If the engine
   cannot be listened to, refuse to publish. Remove the listener when the publish has settled.
4. **F-T-039-106, the SDK's 10-second timeout removes a live sender before we stop it.** Bound the publish ourselves at 8 seconds, with a timer that is passed in
   (default: the app's own schedule helper): stop the track, disconnect, `publish_failed`. A late answer goes through the existing closed path. Say in
   a comment why 8: it must stay below the SDK's 10 (`RTCEngine.addTrack`). Test both SDK branches, with and without a video codec advertised.
5. **F-T-039-103**: accept only the local candidate types `host`, `srflx` and `prflx`; anything else, also other spelling, gives null.
6. **F-T-039-104**: one raw track is published at most once, ever: a module-level `WeakSet` of raw tracks, filled before the first await. A second attempt, in this room or
   another, throws `capture_unavailable` and does NOT stop the track of the rightful owner.
7. **F-T-039-109**: correct the comment (the installed `Room` does not satisfy the type by itself; `callScope.ts` casts it) and make `source` the exact string type.
8. **F-T-039-110**: the coverage tests.

Left open on purpose, for S4 to measure on a phone, with a note in `docs/call-lifecycle.md`: 107 (a debug build's own Android log can name a short-lived local track id after an immediate
revoke) and 108 (the SDK's extra native stream is not released after a call).

Limits: `liveKitMedia.ts`, `callRuntime.ts`, `callScope.ts` and `packages/shared` stay unchanged; if a fix needs one of them, stop and ask. No sleeps in tests. Run the touched
jest files and direct importers, typecheck and lint, at most three at once. No Gradle, container or new package. Check before you write a file that it does
not exist. No delete except your own git-ignored scratch with `agent-scratch-clean`; no `dcg allow-once` and no way around a dcg block. Nobody pushes to
`main`, force-pushes or deletes it. Push the branch, update the PR text (each finding with its commit; what stays open; the size now), do not merge.
