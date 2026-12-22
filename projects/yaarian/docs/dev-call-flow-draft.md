# Draft: smallest dev-only call flow for the two-phone run (O-2, O-6)

Facts and options only; nothing is implemented. Read at `main` 53038b7. Paths are under `projects/yaarian/`;
`M/` = `apps/mobile/src/`, `B/` = `services/backend/src/`. Line counts below are rough estimates.

**Main finding:** O-2 is more than missing screens. The shipped app has no native audio or capture stack: audio start
fails and microphone permission answers "denied" (`M/calls/nativeBridges.ts:16-35`, `M/calls/callScope.ts:29-35`),
`publishAudio` rejects (`M/calls/sdkMediaRoom.ts:33`), and capture is off (`M/calls/captureConfig.ts:9`).

**Draft PR #84 is superseded:** `main` has later forms of its code (#85 to #102); no step needs anything only in #84.

## 1. What steps 6 to 13 need

| Step | Exists on `main` | Only in #84 | Missing |
| --- | --- | --- | --- |
| 6 consent | Routes `B/consent/routes.ts:86,140,153`; client methods `M/api/client.ts:249-300`; `ConsentToggle.tsx` (parked) | nothing | Any reachable control; a test forbids the parked one (`apps/mobile/__tests__/parkedModules.test.ts:7,21`) |
| 7 ring, accept | `POST /v1/calls`, actions (`B/calls/routes.ts:401,477`); controller `start`, `accept` (`M/calls/CallController.ts:125,141`); overlay (`M/ui/CallLayer.tsx:27`, `M/viewmodel/callUi.ts:60-80`) | nothing | Call button is off and gets `null` consent (`M/calls/rollout.ts:11`, `M/SignedInApp.tsx:132`); Accept is off (`rollout.ts:5`); no audible ring or push library in `apps/mobile/package.json` |
| 8 audio, transport | Token route `B/rooms/routes.ts:28`; join and capture sequence (`M/calls/liveKitMedia.ts:221-248,255`) | nothing | Audio bridge, capture bridge, `publishAudio`; no way to pass `captureEnabled` from `callScope.ts:41-54`; stats reader (O-6) |
| 9 mic permission | Permission step (`M/calls/liveKitMedia.ts:222-224`); hang up (`CallController.ts:158`) | nothing | Real permission request; a clear "microphone denied" message (no such text in `callUi.ts:30-52`) |
| 10 earpiece/speaker | `setSpeaker` on the join (`M/calls/liveKitMedia.ts:134-137`) | nothing (#84 had a `speaker` method, old design) | Controller method, button, indicator; the audio route bridge |
| 11 interruption | Disconnect handling (`M/calls/CallController.ts`, `onMediaChange`); foreground refresh (`M/ui/CallLayer.tsx:30`) | nothing | Audio focus behaviour of the new bridge (not verified) |
| 12 end | `hangUp` (`CallController.ts:158`); End call button (`callUi.ts:73-76`) | nothing | Nothing beyond steps 7 and 8; room removal not verified at runtime |
| 13 block | `POST /v1/blocks` (`B/safety/routes.ts:38`); `blockPeer` stops media first (`CallController.ts:189`); panel in chat and call (`M/screens/ChatScreen.tsx:74-79`, `M/ui/CallLayer.tsx:58-66`) | nothing | Nothing beyond steps 7 and 8 |

## 2. The gate

`PROJECT.md:142-144`:

> Consent privacy gate (human, D-143, 2026-12-20): T-029 (remove account-row lock coupling between friends;
> F-T-028-2044, F-T-028-2081) MUST be merged before the consent toggle is mounted or the Call button is switched on.
> Until then a friend's concurrent write can change a viewer's request outcome or timing; both switches stay off.

D-143, operator message: "record in that task and in PROJECT.md/ledger that it MUST land before the consent toggle is
mounted or the Call button is switched on." Under "Changes": "New task T-029: remove account-row lock coupling between
friends (2044, 2081); it MUST land before the consent toggle is mounted or the Call button is switched on".

- **A dev-only consent control or call trigger on screen: UNCLEAR.** Neither text mentions development builds, either
  to include or to exempt them. This is question 1.
- **A script calling the API:** it mounts no toggle and switches on no button, so the words do not reach it. Whether
  their purpose does is not stated.
- **T-029 is not fully merged:** S5b (PR #164) was open when this was read.
- **Other switches, not part of D-143:** D-117 shipped the Call button and Accept off until a physical-device
  measurement and T-014 Backend A (#91, #93, now merged). Capture stays off until that measurement
  (`M/calls/captureConfig.ts`). This is question 2.
- D-053 (b): F-T-023-3, 5 and 101 must pass before the real toggle returns. D-188 (join sweep) does not bear on this.

## 3. Options

| | A: dev-only panel on the app's own call code | B: phones as media clients, script drives consent and calls | C: wait for the real UI |
| --- | --- | --- | --- |
| Proves in 6-13 | 6 to 13 on the real routes, `CallController`, overlay and block path | 8 transport and audio; server side of 6, 7, 12, 13 | 6 to 13 on what users will get |
| Does not prove | Real consent UI and consent sync; push or ringtone; production switches | App ring and accept, app mic stop and leave (12, 13), in-app block; 9 and 10 only for throwaway code | Nothing until it ships |
| Files | New `M/dev/` (audio and capture bridges, panel, stats); edits to `SignedInApp.tsx`, `callScope.ts`, `sdkMediaRoom.ts`, `CallController.ts`, `callTypes.ts` (speaker); tests | New script and loopback token server; new dev media screen with its own audio and mic handling; extra `adb reverse` port in `scripts/two-phone-run.sh` | T-018 and T-015 follow-up files (not scoped) |
| Changed lines | 600 to 750, so two PRs | 450 to 600, so two PRs | None for this run; the native work in A is still needed |
| Critical paths (`ship/critical_paths.txt`) | None touched; it does handle the microphone and room token | None touched; it hands room tokens to phones by a new route | Per the real tasks |
| Kept out of production | `__DEV__` and `environment === "development"` guard around a `require`; a release build claiming development fails closed (`M/config.ts:25-30`). Needs a release-bundle check: that Metro drops the code is not verified | Script and server never ship; the screen needs the same guard and check | Not applicable |
| Thrown away later | Panel and consent buttons. Bridges and stats reader can be kept if written to the `AudioBridge` and `CaptureBridge` interfaces | Almost all of it | Nothing |

Notes on B: the script cannot act for phones that signed in through the app (their session tokens are on the phones),
so it must own both accounts and hand each phone a room token that lives at most 60 s. Neither path exists today.

**The evidence favours A.** Steps 12 and 13 check that the app stops its microphone and leaves; only A and C run that
code. A and B both need new native audio work, and B adds a token hand-off that is then discarded. A depends on the
answers to questions 1 and 2.

## 4. O-6: transport and remote port only

Read from installed `livekit-client` 2.26.3, `@livekit/react-native` 3.2.0 and `@livekit/react-native-webrtc` 150.2.0.

- Public route: `publication.track.getRTCStatsReport()` (`livekit-client` `LocalTrack.ts:606`, `RemoteTrack.ts:76`),
  which calls `RTCRtpSender.getStats()` or `RTCRtpReceiver.getStats()`. Android copies stat members by name
  (`StringUtils.java:48-49`).
- Fallback: `room.engine.pcManager.publisher.getStats()` and `.subscriber?.getStats()` (`PCTransport.ts:999`);
  `engine` is marked `@internal` (`CoreRoom.ts:178-181`), so an upgrade may break it.
- Parse: `transport.selectedCandidatePairId` -> that `candidate-pair`.`remoteCandidateId` -> that `remote-candidate`;
  return only `protocol` and `port`. If any link is missing, return `none` (step 8 is then BLOCKED).
- Never log or show the report, and do not use `getConnectedServerAddress()` (`RTCEngine.ts:865`): it returns the address.
- Show sending and receiving separately on each phone; both must be `tcp` / `7881`.
- The app wraps `Room` (`M/calls/sdkMediaRoom.ts:19`), so the reader needs one new method on that wrapper.

## 5. Runbook fixes to land with it (PR #167 head 1c82630; all MINOR, open)

Source: `ship/reports/review-artifacts/T-020/pr167-opus-r2-findings.json` in the main checkout (local file).

- F-T-020-341: however the run ends once section B step 3 has run, require step 14 (section B, the Pass 2 "no" line,
  the failure rule); otherwise the shared LiveKit stays stopped.
- F-T-020-342: record "shared LiveKit running" on the first pass only, never change yes to no; own code block.
- F-T-020-343: add helper tests for only `force_tcp`, only node IP, and two containers; the docker double answers only
  for project `yaarian-two-phone` (`apps/mobile/scripts/check_two_phone_run.py`).
- F-T-020-344: say the section B pass commands run in T3 from `projects/yaarian/`.
- F-T-020-345: step 14: Postgres and Redis are left running even if this run started them; "never recreated" holds only
  with the original `YAARIAN_*` ports.
- Also needed with the flow: O-2 and O-6 text, the control names for steps 6 to 13, and step 10's indicator.

## 6. Questions

**Design seat (one question):**

> Where should a dev-only native audio and capture bridge attach, so that the app's `CallController` runs unchanged on
> two phones, capture is stopped synchronously on hang-up and block, and no release build can reach it?
> Read: `M/calls/{nativeBridges,audioQueue,mediaTypes,liveKitMedia,sdkMediaRoom,callScope,callRuntime,captureConfig}.ts`,
> `apps/mobile/docs/call-lifecycle.md`, `M/config.ts`, `apps/mobile/__tests__/parkedModules.test.ts`.

**For the human:**

1. Does the D-143 gate cover a development-only build, run against a local backend with test accounts?
   (a) No: a dev-only consent control and call trigger may be built and used before T-029 is merged.
   (b) Yes: build and run it only after T-029 is merged.
   (c) Before T-029, consent and call start go by script only; no on-screen control for either.
2. May a development-only build turn on microphone capture and Accept before the physical-device measurement?
   (a) Yes, and this run is the first measurement.
   (b) No: the native bridge is measured on devices on its own first.
3. In step 7, is the in-app incoming-call screen (app open, no sound) enough for "B's phone rings"?
   (a) Yes, for this run. (b) No: an audible ring is required.

## Not verified

Nothing was run: no tests, build, containers or phones. Not checked at runtime: stats contents on Android (whether the
per-sender report includes the candidate pair), release-bundle removal, audio focus on interruption, room removal after
end and block. SDK sources were read from another worktree's installed packages at the same pinned versions.
