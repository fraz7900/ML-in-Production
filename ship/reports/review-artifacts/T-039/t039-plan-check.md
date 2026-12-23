# T-039 plan check: `android-audio-plan.md` against the installed SDK sources

Checked 2026-12-22 at `12edf363`, after `npm ci --ignore-scripts`. No Gradle, prebuild, container, code change or commit.
**P** = PROVEN (I read or ran it). **S** = SUSPECTED.

**Main result: the first phone proof needs no Kotlin and no new Android permission.** Plan slices 4 and 5 leave the path to the first proof.

Short names used below:

- `LKM` = `@livekit/react-native/android/.../LivekitReactNativeModule.kt`; `ASM` = `.../audio/AudioSwitchManager.java`
- `GUM` = `@livekit/react-native-webrtc/android/.../GetUserMediaImpl.java`; `WM` = `.../WebRTCModule.java`
- `lk/` = `livekit-client/src/`; `app/` = `projects/yaarian/apps/mobile/src/calls/`
- `W/` = `github.com/webrtc-sdk/webrtc` at `a545de45`, the last `m150_release` commit before library 150.7871.04 was published. The Java recorder there matches the bytecode in the local Gradle cache (P). That the C++ is from the same commit is inferred from dates (S). I mark claims read there **P\***.

## 1. AudioBridge

- **The race is real (P).** `startAudioSession` and `stopAudioSession` have no Promise and return at once (LKM:119-127). The work is posted to the main thread (ASM:130, 152). `start()` does nothing if `audioSwitch != null` (ASM:128), and only the queued stop clears it (ASM:156). So stop(A) then start(B) before the main thread runs: B's start is skipped, then A's stop runs, and B has no audio session.
- `selectAudioOutput` returns a Promise, but resolves it before the posted work runs (LKM:136-140, ASM:185). It is not a confirmation (P).
- **"Cannot be JS-only" (plan line 42) is wrong for start and stop.** There is a readable native state: `getAudioOutputs()` (LKM:129-134) returns `[]` when `audioSwitch` is null (ASM:175-181).
  - After stop: `audioSwitch` becomes null only after `audioSwitch.stop()` returned (ASM:153-156), so `[]` means stopped (P).
  - After start: the list is filled by the Android device callback, which is registered inside `start()` and delivered later on the main thread. `activate()` (audio mode and focus) runs in the same block as `start()` (ASM:144-145). So a non-empty list means active (P from bytecode; not run on a phone).
  - The device list is a `ConcurrentSkipListSet`, so reading it from another thread is safe (P).
  - **Trap:** between start and the first device callback the list is also `[]`. If a start was never confirmed, `[]` after stop proves nothing. Rule: accept `[]` only if a non-empty list was seen for that session; otherwise fail closed.
- **Options compared:**
  - Process-wide JS queue alone: necessary, not sufficient, because the calls return early.
  - Queue plus readable state: sufficient for start and stop.
  - Keep the session open between calls: reject. The phone stays in call mode and holds audio focus from other apps.
  - Own Kotlin module: only needed to confirm the route (speaker or earpiece); no JS getter returns the selected device.
- **Recommendation: one process-wide queue plus polling `getAudioOutputs()` with a deadline (for example 2 s).** On timeout return `applied: false`; `app/audioQueue.ts:98-117` already fails closed on that.
  - The queue is per session today (`app/callScope.ts:29-35, 42-48`); move it to module level.
  - `app/audioQueue.ts:4-5, 17` requires acknowledgement "from inside the native operation". Polled native state is a different kind of proof, so the orchestrator must accept that wording change.
- **Missing from the plan:** the default order puts the speaker before the earpiece (ASM:120-124). "Earpiece first" needs `configureAudio({ android: { preferredOutputList: ["bluetooth","headset","earpiece","speaker"] } })` before start, because the list is read when the switch is created (ASM:131-136) (P).

## 2. CaptureBridge

**Steps between "ask" and "recording":**

1. JS queues the permission request and waits for it (`@livekit/react-native-webrtc/src/getUserMedia.ts:40, 52`; `Permissions.ts:122`) (P).
2. JS calls native `getUserMedia` with no abort check (`getUserMedia.ts:108`); it runs on one WebRTC worker thread (WM:905-906) (P).
3. Native creates an audio source and a track and nothing else (GUM:123-160, 238-279). **No microphone is opened** (P). The recorder's Java start methods are not called anywhere in the two LiveKit packages (P, grep).
4. `publishTrack` adds the track to the connection and negotiates with the server.
5. When the sending stream starts, WebRTC opens the microphone: `W/audio/audio_state.cc:136-164` (P\*).

So the plan's premise (line 44, F-T-015-104) is wrong for Android: a late permission grant or a late `getUserMedia` cannot record. **The boundary to protect is publish, not `getUserMedia`.** iOS was not checked.

**Can the microphone open after our code revoked the call?** Yes, in one narrow case (P\* for the code path, S for how often):

- `track.stop()` disables the track and releases it (`MediaStreamTrack.ts:123-129`, WM:985-1004). Disabling the only sending track stops the recorder (`W/media/engine/webrtc_voice_engine.cc:1717-1731`).
- If stop lands while a publish is still negotiating, the stream can start afterwards. `AddSendingStream` opens the microphone without checking mute (`audio_state.cc:147-158`). It then stays open until the connection closes.
- Our `release()` starts `room.disconnect()` in the same turn (`app/liveKitMedia.ts:139-151`). The SDK sends "leave", removes the senders and closes the connection (`lk/room/CoreRoom.ts:1142-1149`, `lk/room/PCTransportManager.ts:168-182`). The leave write does not wait for the server (`lk/api/WebSocketStream.ts:122-124`) (P).

**How long, and does audio leave the phone?**

| Moment of the revoke | Microphone open after it | Audio that can leave |
| --- | --- | --- |
| During the permission prompt or `getUserMedia` | None (P) | None |
| During publish | Until the connection closes: normally a fraction of a second (S). No proven hard limit: a blocked JS or WebRTC thread extends it | Silence only: the track is already disabled (P\*, not measured) |
| During an active call | Until the disable command reaches the WebRTC thread (S: normally a fraction of a second) | Real speech for that same short time |

The recorder is stopped before the 2-second thread wait, so that wait does not extend recording (`W/.../WebRtcAudioRecord.java:786-850`, same order in the cached bytecode) (P).

**Verdict: JavaScript is enough for the development proof. No Kotlin fence.** A fence around `getUserMedia` would protect a step that does not record. Conditions:

- Order stays: check the signal after permission, after `getUserMedia` and after publish; `track.stop()` first, then disconnect. `liveKitMedia.ts:221-247` already does this.
- Never unpublish without stopping first: once the source is detached, the mute path no longer stops the recorder (`webrtc_voice_engine.cc:1700-1717`) (P\*).
- Publish the raw `MediaStreamTrack` with `source: Microphone`. The SDK then marks it user-provided (`lk/room/participant/LocalParticipant.ts:810-816`) and never reopens it by itself (`:1683, 1923-1924`; `lk/room/track/LocalAudioTrack.ts:84-93`) (P). Do not use `setMicrophoneEnabled` or `createLocalAudioTrack`; those tracks can call `getUserMedia` again.
- Mute closes the microphone and unmute reopens the same track natively (P\*). Expect the green dot to disappear on mute.

Measure on the phone without native code: `adb shell dumpsys audio` and logcat tag `WebRtcAudioRecordExternal`. Keep `NATIVE_CAPTURE_ENABLED = false` for shipped builds until measured; `captureConfig.ts:1-9` needs its Android reasoning corrected.

## 3. The `ws://` loopback exception

- **The three locks are not independent (P).** Lock 1 is `resolveAppEnvironment(raw, __DEV__)` (`App.tsx`, `config.ts:25-30`). Lock 2 only reads lock 1's result (`roomTokenPolicy.ts:16-18`). Lock 3 reads the same `__DEV__` plus lock 1's result. A bundle built with the dev flag on opens all three. They are useful layers with one root. The plan should say so and add a test on a real release bundle.
- **Where a `ws://` or `http://` address can be opened (P):**

| Place | Carries a token? | Guarded? |
| --- | --- | --- |
| `lk/api/SignalClient.ts:573` (connect and SDK reconnect, same address) | Room token in URL | `connectRoom` checks the first address only |
| `lk/api/SignalClient.ts:1332` (`/validate` after a failed upgrade) | Room token in URL | Yes, `fetchGuard.ts` |
| `lk/room/RegionUrlProvider.ts:39` | Room token in header | Yes, `fetchGuard.ts` |
| `lk/room/RTCEngine.ts:2498, 2526`; `CoreRoom.ts:723, 727` | No (HEAD request) | Not needed |
| `src/events/eventSocket.ts:51`, backend HTTP | Session token, not in URL | `config.ts:42-53`: loopback only in development and test |
| Plan section 4 step 4, port 8089 handoff | **Session tokens in an HTTP body** | **New path, no rule covers it yet** |

- `fetchGuard` does not cover `WebSocket`; `connectRoom` is the only check there (P). On LiveKit Cloud the SDK may also switch to a region address from the server without our check (`CoreRoom.ts:814, 1027`). This does not affect the local server; review it before any move to Cloud (S).
- **Does Android block 127.0.0.1? Not in a development build (P for the files, not run).** The Expo template sets `usesCleartextTraffic="true"` for `debug` and `debugOptimized` (`expo/template.tgz`); the main manifest does not set it. For release, apps targeting API 28+ default to blocked ([application element](https://developer.android.com/guide/topics/manifest/application-element)).
- **But Android is not a dependable extra lock for loopback in release:** from Android 17, localhost cleartext is allowed unless the app configures localhost itself ([network security config](https://developer.android.com/privacy-and-security/security-config)). Add an explicit localhost block for release before beta.

## 4. Permissions, foreground service, Bluetooth

**Smallest list for the first proof (screen on, app in front): nothing new.**

| Permission | First proof | Note |
| --- | --- | --- |
| `RECORD_AUDIO` | Yes, asked at run time | Already in `app.json` |
| `INTERNET`, `MODIFY_AUDIO_SETTINGS`, `ACCESS_NETWORK_STATE` | Yes, automatic | Already allowed in `generatedConfig.test.ts:23-31` |
| `FOREGROUND_SERVICE`, `FOREGROUND_SERVICE_MICROPHONE`, a microphone service | Later | Needed to keep the microphone in the background ([types](https://developer.android.com/develop/background-work/services/fgs/service-types), [Android 9 limits](https://developer.android.com/about/versions/pie/android-9.0-changes-all)) |
| `POST_NOTIFICATIONS` | Later | Goes with the service |
| `BLUETOOTH_CONNECT` | **Probably never for this library** | See below |

- Drop "lock B's screen for 30 s" from the first proof (plan step 9). Turn on "Stay awake" in developer options.
- **The plan's Bluetooth claim (line 120) is not supported.** The `AudioSwitch` class in use has no Bluetooth permission check; it finds headsets through `AudioDeviceInfo` (P, bytecode). It still routes with `setSpeakerphoneOn` and `startBluetoothSco` and never calls `setCommunicationDevice` (P). Both are deprecated since API **34**, not 31 ([AudioManager](https://developer.android.com/reference/android/media/AudioManager)). Whether Bluetooth sound works on a given phone is unknown (S). Use wired headphones or separate rooms first.
- `@livekit/react-native`'s own manifest already adds `FOREGROUND_SERVICE` and `BLUETOOTH_ADMIN`, and the WebRTC package adds a screen-share service (P). `generatedConfig.test.ts` reads Expo's config, not the merged Android manifest, so it cannot see these (S). Check the merged manifest before beta.
- Echo cancellation and noise suppression use the hardware on Android 10+ (`LiveKitReactNative.kt:87-96`) (P).

## 5. Shortest path to "I hear the other phone"

Yes, smaller: **four small PRs, no Kotlin, no new permission, no new APK** if one built from the current lockfile exists (all changes load through Metro).

1. `ws://` loopback gate (plan slice 1).
2. Real publish, unpublish, mute and stats in `sdkMediaRoom.ts` (plan slice 2).
3. Android bridges in JavaScript: process-wide queue, polled `AudioBridge`, `PermissionsAndroid` + `getUserMedia` `CaptureBridge`. Replaces plan slices 4 and 5.
4. Development-only harness and host script (plan slice 6).

Run it first with **one phone and one Node peer** playing a tone, then with two phones.

**Rules it keeps:** tokens come only from the server's eligibility check; phone B's own tap sends `accept`; the microphone starts only after the room is active (`CallController.ts:382-388` order, repeated in the harness); loopback only; shipped `NATIVE_CAPTURE_ENABLED`, `CALL_ACCEPT_ENABLED` and `CALL_START_ENABLED` stay `false`; no consent switch or Call button (D-241 Q1a, D-269).

**Left for later:** speaker button, mute UI, screen lock, Bluetooth, phone-call interruptions (the focus listener is empty, ASM:36-38), full on-screen ring, iOS.

## 6. A check without any phone

**Yes: run the TCP-only LiveKit beside the shared one, on other host ports. The shared LiveKit does not need to stop.**

- **It would prove:** LiveKit 1.14.1 obeys `force_tcp`, advertises `127.0.0.1` with the right port, and carries audio both ways over TCP only. This is the largest untested assumption (plan risk 1).
- **It would not prove:** `adb reverse`, Android networking, the microphone or audio routing.
- **Trap:** LiveKit advertises its own container port (runbook O-5). Mapping host 17881 to container 7881 would send clients to 127.0.0.1:7881, the **shared** LiveKit. The container port must also be 17881.
- **As written, `e2e-media.ts` cannot do this:** the address is fixed at lines 16 and 75, it only runs as a child process with an IPC message (line 117), and it does not check the transport. `e2e-backend.ts:89` and `e2e-smoke.ts:33` also fix port 7880.

**Exact steps (for the orchestrator; I ran only the `config` render, which is correct, and ports 17880-17881 were free):**

1. In a small PR, let `e2e-media.ts` read `E2E_LIVEKIT_ORIGIN` (default unchanged). When `E2E_EXPECT_TCP_PORT` is set, assert from `room.getRtcStats()` that the nominated pair is `tcp` with that remote port (stats shape: S).
2. In the same PR add `infra/docker-compose.tcp-probe.yml`:
   ```yaml
   services:
     livekit:
       environment:
         LIVEKIT_CONFIG: '{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
       ports: !override
         - "127.0.0.1:17880:7880"
         - "127.0.0.1:17881:17881"
   ```
3. Add `scripts/e2e-media-tcp.ts` (no backend or database). With `livekit-server-sdk`: create one room through `http://127.0.0.1:17880` (needed, `auto_create` is false), sign two 60-second tokens with the compose file's development key, fork `e2e-media.ts` with the two variables, and send `{ callId: roomName, peers }`.
4. Start, from `projects/yaarian/`:
   `docker compose -p yaarian-tcp-probe -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml -f infra/docker-compose.tcp-probe.yml --profile media up -d --wait --no-deps livekit`
5. Run `npx tsx scripts/e2e-media-tcp.ts`. Pass: exit code 0, both tones received, transport `tcp`, port 17881.
6. Stop with the same `docker compose` prefix and `stop livekit`. Removing the container is a deletion, so ask the human.

If it passes, use ports 17880 and 17881 for the phones too, so the shared LiveKit never stops. `two-phone-run.sh:40-41` refuses any signalling port except 7880 and needs a small change.

## Corrected slice list

| # | Slice | Phone? | Gradle? |
| --- | --- | --- | --- |
| 0 | TCP-only LiveKit check with two Node peers (section 6) | No | No |
| 1 | `ws://` loopback gate, plus a release-bundle test | No | No |
| 2 | Real `sdkMediaRoom` and transport stats | No | No |
| 3 | JavaScript Android bridges, development only | No | No |
| 4 | Development harness and host script, then **proof A** (one phone + Node) and **proof B** (two phones) | Yes, for the proofs | No, if a current APK exists |
| 5 | Mute and speaker UI, clear "microphone denied" message (rest of plan slice 3) | To check | No |
| 6 | Microphone foreground service and notification; add native route confirmation only if proof B shows a need | Yes | Yes |
| 7 | Full on-screen call flow (plan slice 7) | Yes | No |

Slices 0 to 3 can start now; 0, 1 and 2 do not depend on each other.

## What to drop

- The Kotlin `AudioBridge` and the Kotlin `CaptureBridge` lease fence as conditions for the first proof.
- `BLUETOOTH_CONNECT`, and human question 2 for now: no new permission is needed yet.
- The 30-second screen lock and the speaker toggle in the first proof.
- The words "three independent locks" and "cannot be JS-only".

## What to add

- The rule for `[]` after an unconfirmed start (section 1), and the earpiece-first `configureAudio` call.
- A test that a revoke during publish always closes the connection, and a phone measurement of that window.
- A rule and a review for the port 8089 session-token handoff: loopback, one use, development only, never logged.
- An explicit localhost cleartext block for release builds before beta.
- An orchestrator decision on the acknowledgement wording in `audioQueue.ts:4-5, 17`.
- Keep Wi-Fi or mobile data on during the test: WebRTC may find no network interface in airplane mode (S).
