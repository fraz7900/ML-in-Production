# Fact check: dev-call-flow-draft.md (draft commit 0b63f91, T-020, O-2 and O-6)

Read-only check, 2026-12-22. App code is the same at the draft commit and at `main` abd40df. `M/` = `projects/yaarian/apps/mobile/src/`,
`T/` = `apps/mobile/__tests__/`. READ = seen in code, a decision or a package source. INFERRED = my reasoning. Nothing was run.

## Errors that change the plan

1. **Missed blocker: the app refuses the runbook's LiveKit address.** `connectRoom` accepts only `wss://`, "no `ws://` even on
   loopback" (`M/calls/liveKitSignaling.ts:35-41,53`). The runbook uses `ws://127.0.0.1:7880`. Every join on the app's path
   ends in `insecure_signaling`, even with bridges and screens built. Tests pin it: `T/liveKitSignaling.test.ts:61-73`,
   `T/liveKitSdkContainment.test.ts:160-164`. The sources conflict: PROJECT.md (2026-12-17), D-006 and T-020 allow loopback `ws://` in
   development; D-113 says the room token travels over "wss:// only". This needs the human (question 2 in the covering message).
2. **Missed steps: 4 and 5 also need a consent control.** Step 4 tries to turn consent on before warm-up; step 5 repeats it after.
   The draft and O-2 start at step 6. Without a control or a script, the run stops at step 4.
3. **Missed native work.** The bridges must acknowledge from inside the native operation (`M/calls/audioQueue.ts:18`;
   `docs/call-lifecycle.md`, "Native audio lease and completion"). The stock Android start and stop return no result and
   post to a handler (`LivekitReactNativeModule.kt:120-127`, `AudioSwitchManager.java:130,152`). Honest bridges need native
   Android code; the repo has none. A JS-only wrapper would report success it cannot know, and could not be kept.
4. **Out of date:** #164 (S5b) merged 2026-12-22 06:48Z. T-029 is still unfinished: S5c, S5d-1 and S5d-2 remain (D-233, D-238).

## The eight answers

1. **Partly true.** The app's call code cannot produce audio: start rejects, permission is "denied", acquire returns null
   (`M/calls/nativeBridges.ts:16-25`), `publishAudio` rejects (`sdkMediaRoom.ts:33`), capture is off (`captureConfig.ts:9`).
   "No native audio or capture stack" is too strong. The LiveKit and WebRTC packages are installed, `index.ts:9` registers their
   globals, and `app.json` declares RECORD_AUDIO. Missing: the app's bridges, publishing and loopback signalling. A separate screen
   calling the SDK directly could probably produce audio (INFERRED), but it would bypass the lease, stop and token guards.
   Parked: `ConsentToggle`, `SettingsScreen` and four sync modules (`T/parkedModules.test.ts:7`).
2. **"Unclear" is right for the words.** PROJECT.md: T-029 "MUST be merged before the consent toggle is mounted or the Call button is
   switched on. Until then a friend's concurrent write can change a viewer's request outcome or timing; both switches stay off."
   D-143: "it MUST land before the consent toggle is mounted or the Call button is switched on". No exemption for development builds.
   The reason is a leak between friends; one operator holding both test accounts has nobody to leak to (INFERRED). An unwritten
   exemption is still the human's to give. D-239 Q2 (PENDING) also recommends a separate yes before the switch is shown.
3. **True for capture, with a different owner than the draft implies.**
   - Capture off: an orchestrator note citing D-004 (`captureConfig.ts:2`). D-004's text sets no such rule.
   - Call button off, both switches flipped after the measurement and T-014 Backend A: D-117, by the orchestrator under a standing instruction.
   - Accept off until T-014's contract and backend: D-112, by the human. Met: #90, #91 and #93 are merged.
   - What satisfies it: the app's capture bridge measured on physical Android AND iOS, with native tests seeing the real source stop
     (`captureConfig.ts:4-6`). An Android-only run cannot flip the shipped switch.
   - The human already chose a two-phone prototype with microphone audio (D-001, D-006), so capture in that run is not a new permission.
4. **True in substance; one wording fix.** #84 has two source modules, `CallController.ts` and `callApi.ts`, plus a `Call-View: 2`
   transport change. Later forms of both are on `main`. Only #84's controller has `mute`, `speaker` and a `speaking` field. On `main`
   the adapter has `setMuted` and `setSpeaker` (`liveKitMedia.ts:129,134`) with no controller method (known gap F-T-015-607).
   Step 10 needs that small method; writing it new is easier than porting. #84 is still an open draft PR.
5. **Critical paths: true. Size: too low. File list: incomplete.** No listed file matches `ship/critical_paths.txt`.
   - Measured, source + test lines: #96 193+624, #97 149+604, #99 377+1323, #101 158+462, #102 393+1091. Tests are about 3 to 4
     times the source. 600 to 750 in total leaves room for about 150 to 190 source lines at that ratio.
   - Missing from the list: native Android code, `liveKitSignaling.ts` and its two tests, `callUi.ts` (step 9 text), `callRuntime` options.
   - INFERRED: 1,000 to 1,600 lines with tests, so three or four PRs under the 400-line rule. Review it as critical anyway:
     it handles the microphone and the room token.
6. **B is described unfairly; a cheaper first step exists.** The draft says neither the script nor the token path exists. The script mostly
   does: `scripts/e2e-consent-call.ts` (370 lines) registers accounts, befriends, warms up, consents, calls, accepts and gets real tokens;
   `e2e-media.ts` sends audio both ways between two Node clients. Missing: the hand-off to phones and a phone screen. C is fair.
   - **Option D, audio only:** the phones join one call as media clients with tokens from that script. No consent, call or accept UI.
     INFERRED size: 300 to 500 lines with tests. It proves step 8 (voice both ways, ICE/TCP 7881, O-6) and SDK permission and routing.
   - D leaves unproven: steps 4 to 7 on screen, the app's own stop and leave (12, 13), in-app block, and the app's bridges.
   - Keep tokens from the backend's token route. A token signed by hand for a test room is smaller, but breaks "issued only when
     `roomTokenEligibility` passes" (PROJECT.md). D also needs the loopback answer (error 1).
7. **API true; content on a phone not checkable here.** Versions match (2.26.3, 3.2.0, 150.2.0). `getRTCStatsReport` exists
   (`LocalTrack.ts:606`, `RemoteTrack.ts:76`). Android implements sender, receiver and whole-connection stats
   (`PeerConnectionObserver.java:249-287`) and copies every member (`StringUtils.java:47-50`). livekit-client itself reads
   `selectedCandidatePairId` from the transport entry (`PCTransport.ts:1014`). `engine` is `@internal`: true. That a per-sender
   report includes the transport and pair on Android needs one device check; keep the whole-connection fallback.
8. **Needs per step:**

| Step | Consent control or script | Call and Accept on | Loopback `ws://` | Audio bridge, capture, publish | Other |
| --- | --- | --- | --- | --- | --- |
| 1-3 | no | no | no | no | none; screens exist |
| 4, 5, 6 | yes | no | no | no | none |
| 7 | yes (state) | yes | yes, for the in-call state | audio start, for the in-call state | none |
| 8 | yes (state) | yes, or a script | yes | yes | stats reader (O-6) |
| 9 | yes (state) | yes | yes | yes | permission request, denied text |
| 10 | yes (state) | yes | yes | yes | speaker method, button, indicator |
| 11 | yes (state) | yes | yes | yes | audio-focus behaviour unknown |
| 12, 13 | yes (state) | yes | yes | yes | stop and leave code exists |
| 14 | no | no | no | no | none |

## Recommended order (INFERRED)

D first: it tests the riskiest unknown, audio over TCP, without the D-143 switches. Then A after T-029, for steps 4 to 13.

## Decided by the orchestrator, not the human

- **Capture and Accept in the development build (old question 2):** allowed for this run by D-001 and D-006; D-112's condition is met.
  Conditions: development build only, shipped switches stay off, the microphone-stop check runs first, and Android results do not flip them.
- **Ring sound (old question 3):** step 7 asks that B "is notified within 5 s". The on-screen ring meets that. Log "no sound" as a limit.

## Not verified

No build, phone, container or test was run. Unverified: per-sender stats on Android, audio over TCP 7881, audio focus, removal of
development code from a release bundle, whether a direct SDK screen works, and all INFERRED sizes. PR #167 (O-1, O-3) is open.
