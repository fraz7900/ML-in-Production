# T-039 S3: Android sound and microphone bridges in JavaScript

Branch `agent/T-039-s3-android-bridges`, stacked on `agent/T-039-s2-media-room` (#194). One PR, about 400 changed lines, tests included; it merges after #194.
Only `projects/yaarian/apps/mobile/**`. Spec: `tasks/T-039.md` (S3 and "Rules for every slice"). Facts about the library, with file and line:
`t039-plan-check.md` in this folder, sections 1, 2 and 4. Decision: D-272.

Goal: the two native parts that are missing before one Android phone can hear another. Nothing uses them yet: the test harness (S4) will. What ships does
not change: `callScope.ts` keeps `createUnavailableNative`, and the three switches stay `false`.

## Build

1. **`androidAudioBridge.ts`**, an `AudioBridge` on the library's `AudioSession`:
   - `start`: `configureAudio` with the earpiece before the speaker (`["bluetooth","headset","earpiece","speaker"]`) BEFORE `startAudioSession`; then read
     `getAudioOutputs()` again and again until the list is not empty, for at most 2 seconds. Not confirmed in time: `applied: false`.
   - `stop`: `stopAudioSession`, then wait until the list is empty, at most 2 seconds. An empty list proves "stopped" ONLY if this bridge saw a filled list
     after its last start; otherwise `applied: false` (right after a start the list is empty too).
   - `setRoute`: the library cannot confirm a route. Ask for it and answer `applied: false`; S5 decides about a speaker button.
   - Timer and clock are passed in, so that tests use fakes.
2. **One queue for the whole process**: the bridge and its `createAudioQueue` are made once, at module level, so that two sessions can never have two queues.
3. **`androidCapture.ts`**, a `CaptureBridge` that returns `PublishableCaptureTrack`:
   - `requestPermission`: `PermissionsAndroid` for the microphone; anything but "granted" is "denied".
   - `acquire`: check the signal, then `getUserMedia({ audio: true, video: false })`, then check the signal again. Aborted meanwhile, no audio track, or more
     than one: stop every track of the stream and return null. Never video, never `setMicrophoneEnabled`, never `createLocalAudioTrack`.
   - The track reports real `live`, `enabled` and `nativeMuted` values; `stop()` is synchronous and may be called twice.
4. **`createAndroidDevNative(parts)`** in `nativeBridges.ts`: gives these bridges only when `__DEV__` is true, the environment is development or test (use the
   same function as the signalling gate), and the platform is Android. In every other case it gives what `createUnavailableNative` gives.
5. **Words** in `audioQueue.ts` (lines 4-5 and 17): an acknowledgement is the native state read back, in development builds only (D-272). It must be
   measured on a phone before a shipped build uses it. `captureConfig.ts`: on Android, `getUserMedia` opens no microphone; the publish does. Values unchanged.
6. Open points of #194: F-T-039-81 (a test that a peer-reflexive local candidate stays readable), 82 (the comment must say that nothing in the app
   checks bytes yet), 83 (the header of `pr194OpusR1Repro.test.ts`).

## Tests first (red, then green), with fakes of the library; no sleeps

- Start: order configure, start, read; a list that fills late; one that never fills; one that throws.
- Stop: empty after filled is confirmed; empty without ever filled is not; a list that never empties is not.
- Stop for call A, then start for call B at once: B starts only after A is confirmed stopped; when A is not confirmed, B fails closed.
- Two sessions share one queue.
- Capture: denied, "never ask again", aborted before, during and after `getUserMedia`, a stream with a video track; every track is stopped in every refusal.
- `createAndroidDevNative`: release, staging, production, unknown environment and iOS all get the unavailable parts. The release-bundle test of S1 still passes.
- No device name, track id or error text of the library reaches a log.

Then the jest files that import the changed modules, typecheck and lint; independent parts at the same time, at most three at once. CI runs the full suite.

## Limits

No Kotlin, no new permission, no change to `app.json`, no Gradle, no `expo prebuild`, no new package. No change to `liveKitMedia.ts`, `sdkMediaRoom.ts` (except
comment 82), `callRuntime.ts`, `callScope.ts`, `packages/shared` or the server. `callRuntime.ts` is being changed by T-033 S3. Weaken no existing
assertion. Where the library decides, cite file and line from `node_modules`. No delete except your own git-ignored scratch with
`agent-scratch-clean`; no `dcg allow-once` and no way around a dcg block. Nobody pushes to `main`, force-pushes or deletes it.

## Report

`shipctl report T-039 --status done|blocked ...` with the slice and head SHA. Open the PR against `main` (not a draft), say that it is stacked on #194, and
do not merge it. List what only a phone can prove.
