# T-039 S4: the smallest harness with which two Android phones hear each other

Design note, 2026-12-23, read at `9f85f592` (S3, #201). It assumes that #194, #200, #201 and #202 are merged. Nothing here was run on a phone.
**P** = proven (I read it or ran it). **S** = suspected. `app/` = `projects/yaarian/apps/mobile/`; `backend/` = `projects/yaarian/services/backend/src/`;
`scripts/` = `projects/yaarian/scripts/`. Spec: `tasks/T-039.md`. Decisions: D-004, D-265, D-272, D-280, D-285, D-287.

## 0. The design in short
- **On the phone:** a second root component in a new folder `app/dev/`, loaded only in a development build that Metro serves with one variable set.
  It uses the app's own sign-in, API client, call controller, Android bridges and call overlay. New are only: a Start button, automatic
  pairing, a Call button, a timer and a "reading" line every 5 seconds.
- **On the computer:** one command, `npx tsx scripts/phone-call-test.ts --proof a|b`. It starts everything, watches, measures, stops everything and
  prints PASS, FAIL or UNKNOWN. A fresh database for each run makes pairing trivial: the only other account in it is the other phone.
- **The person:** taps Start and allows the microphone on each phone, taps Call on one and Accept on the other, listens, then taps End, and later Block.

## 1. How it is reached, and why it is not in a release
**Entry.** `app/index.ts:11` registers `App`. It becomes, after the fetch guard and the LiveKit globals (order kept, `entryPoint.test.ts`):

```ts
if (__DEV__ && process.env.EXPO_PUBLIC_CALL_HARNESS === "1") registerRootComponent(require("./dev/CallHarness").default);
else registerRootComponent(App);
```

- **Metro can leave the file out (P).** With `dev: false`, Expo replaces `__DEV__` with `false` (`babel-preset-expo/build/configs/expo.js:235`), then folds
  constants (`@expo/metro-config/build/transform-worker/metro-transform-worker.js:403-404`), and only then collects the `require` calls (`:452`). I ran
  the folding plugin in memory on exactly these lines: the `require` is gone with `dev: false` and stays with `dev: true`. It must be a
  `require` inside the `if`: a normal `import` at the top would be bundled.

**The test that proves it** (extends `app/__tests__/releaseBundle.test.ts`, which today bundles a small test entry, not the app):
1. Build the graph of the REAL `index.ts` with `Metro.buildGraph` (`metro/src/index.js:407`), `dev: false`, with `EXPO_PUBLIC_CALL_HARNESS=1` and
   `EXPO_PUBLIC_APP_ENV=development` set. No module path may lie under `app/dev/`. `App.tsx` must be in it, so that the test cannot pass on an empty graph.
2. Control: the same with `dev: true` does contain `app/dev/CallHarness.tsx`. Without it, a wrong path would pass.
3. An import walk (`app/test-support/importGraph.ts`): no file in `src/` and not `App.tsx` reaches `app/dev/`. Only `index.ts` may.
   This covers the JavaScript, not an installed APK, as the existing test says of itself.

**The three switches stay `false`** (`rollout.ts:5, 11`, `captureConfig.ts:9`). No constant changes. The harness passes its own values:
- `captureEnabled: true` and `acceptEnabled: true` go into `createCallRuntime`, which already takes both (`callRuntime.ts:25-26, 49, 54`).
- `scope.owned("calls", …)` returns the first object made under that key (`sessionScope.ts:68-75`). The harness creates the runtime there first, so the app's
  own `CallLayer` finds and shows it (`ui/CallLayer.tsx:28`). `callScope.ts` needs no change. A test must show that both get the same object.
- The native part is `createAndroidDevNative` (`nativeBridges.ts:49-58`), which checks `__DEV__`, environment and platform again. Its `createRoom` keeps
  the SDK room, so that the harness can read statistics.
- Call goes through `startCallHandler(runtime, friendship, true, consent)` (`callScope.ts:62-72`): no button before the server says "mutual".

**One change in shipped code:** `AppRoot` (`App.tsx:23`) gets an optional `screens` prop, `{ signedOut, signedIn }`, whose defaults are `RegisterScreen` and
`SignedInApp`. Reason: #200 puts renewal and the 401 rules into `AppRoot`; a copy in the harness would drift away from it.

## 2. What each phone does, only through `ApiClient`
One **Start** tap on each phone. Its text says what it covers: "I am 18 or older and accept the terms. This phone becomes friends with the other test
phone, sends it one message and allows calls with it." The declaration is then a person's own. Everything after it is automatic:

| # | Step | Call (`app/src/api/client.ts`) | Done when |
|---|---|---|---|
| 1 | Register, random handle without a real name | `auth.register`, as `App.tsx` does | signed in; the token stays in the phone's secure store |
| 2 | Profile: first interest and language of the catalogue | `getCatalog`, `saveMyProfile` | saved |
| 3 | Find the other phone, every 3 s (limit: 30 a minute, `backend/limits.ts:8`) | `discover` | exactly one other account; two or more: stop, `pairing_ambiguous` |
| 4 | Lower account id sends the fixed prompt, the other accepts | `sendFriendRequest`, `actOnFriendRequest` | both see the friendship |
| 5 | Warm up: one message each | `sendMessage` | `getCallConsent` says `warmedUp` |
| 6 | Consent on | `setCallConsent` | `mutual` is true |
| 7 | Ask for the microphone, before any call | `requestPermission` of the S3 bridge | granted; denied: stop with a clear text |

- Then **Call** appears on both phones. The other phone rings in the app's own overlay, and **the person's tap on Accept** sends `accept` (`callUi.ts:66-69`,
  `CallController.ts`, `accept`). The harness never accepts a call itself; a test asserts that nothing in `app/dev/` calls the controller's `accept` or sends that action.
- The steps live in one pure module, `app/dev/pairing.ts`, on a small interface that `ApiClient` satisfies. The Node peer of proof A uses the same module.
- Events come over the normal socket (`connectEvents`). Every step also polls, because events can be lost. A sign-in left from an earlier run gets a 401 from the
  new database, and `AppRoot` returns to Start.
- **Warm-up is not bypassed:** the test backend runs with `WARMUP_MIN_MESSAGES_EACH=1`, which is server configuration, and the server still refuses earlier.
- **Consent** uses today's version 1 route (`client.ts`, `setCallConsent`), on the test's own backend only. This does not touch D-265: nothing is shown to users.

## 3. The steps for the person, and the one command
### Once: let WSL see the phones (nobody has shown this yet)
**Recommended: usbipd**, because usbipd-win 5.3.0, the kernel module `vhci-hcd` and `adb` in WSL are already here (P).
1. Each phone: turn on developer options and USB debugging, plug it in.
2. Windows PowerShell: `usbipd list`. Note the BUSID of each phone (for example `2-3`).
3. **Administrator** PowerShell, once for each phone: `usbipd bind --busid 2-3`.
4. Normal PowerShell, one window for each phone, left open: `usbipd attach --wsl --busid 2-3 --auto-attach`. It attaches again after a replug.
5. WSL, once, **needs `sudo`**. Ubuntu gives USB debugging devices only to a desktop seat (`70-uaccess.rules:92, 129`), which WSL does not have (P):
   ```bash
   echo 'SUBSYSTEM=="usb", ENV{DEVTYPE}=="usb_device", ENV{ID_DEBUG_APPLIANCE}=="android", GROUP="plugdev", MODE="0660"' | sudo tee /etc/udev/rules.d/71-android-plugdev.rules
   sudo udevadm control --reload
   ```
   The user is already in `plugdev` (P). Then replug the phones.
6. Accept "Allow USB debugging?" on each phone, with "always".

**The check that proves it** prints states, not serial numbers: `~/Android/Sdk/platform-tools/adb devices | awk 'NR>1 && NF {print $2}'` prints `device` twice.
`no permissions`: step 5. `unauthorized`: step 6. Nothing: step 4.

**The alternative, adb on Windows,** needs neither step 3 nor `sudo`. But platform-tools must be installed there, perhaps a driver too, and `adb reverse` then ends
at Windows' 127.0.0.1: all ports, sound included, would depend on WSL's localhost forwarding, one more unproven hop. Use it only if usbipd fails.
### Every run
1. Bluetooth off, no headset, Wi-Fi on. Two rooms: in one room the phones howl and prove nothing.
2. From `projects/yaarian/`: `npx tsx scripts/phone-call-test.ts --proof b`.
3. Do what the command and the phones say. Ctrl-C stops everything at any time.
### What the command does
Every value stays inside one process. Ports on the phone: 3000 (app default, `config.ts:10`), 8081, 17880, 17881.

| # | Step | Checked first | If it fails |
|---|---|---|---|
| 1 | Look at the phones: `getprop` for Android version, API level and ABI; the clock; free ports | `--proof a`: one phone, `b`: two, all `device`; clock within 10 s of the computer | names the check from the list above; nothing was started |
| 2 | `phone-test-livekit.sh start` (#202) | its own refusals: port taken, already running | shows its message; if its container was already started, goes to 8 |
| 3 | Backend on a free port, own database, through `withBackend` (`e2e-backend.ts:51`) | shared Postgres and Redis answer on loopback | says which one is missing; never starts or stops shared services; goes to 8 |
| 4 | Metro on 8081, `--localhost --clear`, harness variable set | 8081 is free | last Metro lines, filtered; goes to 8 |
| 5 | `adb reverse` for the four ports, then `/health` asked from the phone itself | none of the four is already mapped by someone else | removes the mappings it made; goes to 8 |
| 6 | App: install the APK only if the app is missing, force-stop it, open the harness by link | APK file is there, ABI fits | names the reason (`install refused`, `no such ABI`); goes to 8 |
| 7 | Watch, measure, guide the person | every pairing step within 60 s | prints step and fixed code; one new try, then goes to 8 |
| 8 | Stop, always, also after Ctrl-C: force-stop the app (so the microphone is off), remove its own mappings, stop Metro and backend, drop its own database, `phone-test-livekit.sh stop` | acts only on what this run started | each part runs even if another fails; a leftover is named with the next step |

- After a crash of the script itself, `phone-call-test.ts --stop` does step 8 from a git-ignored note under `data/` (process ids and ports, no serial).
- `withBackend` needs an options argument: today the LiveKit address, warm-up of 2 and a 2-second ring are fixed (`e2e-backend.ts:80-95`). Defaults stay.
  The harness passes `LIVEKIT_URL=ws://127.0.0.1:17880`, one message, a 60-second ring and `LIVEKIT_TOKEN_TTL_SECONDS=30`.
- **Why 30 (found while reading, P):** the app refuses a room token that lives more than 60 s by the PHONE's clock (`roomTokenPolicy.ts:21-24`), and the
  server gives it 60 s by its own (`backend/rooms/routes.ts:103`). A phone clock that is a few seconds behind would refuse every call. With 30 s, a phone may be about
  30 s off either way. The same defect waits for real users: it needs its own backlog item.
- Link: `exp+yaarian://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081&disableOnboarding=1` (scheme read from the APK; option in
  `DevLauncherController.kt:145`). The screen stays on by itself in development builds (`expo/src/launch/withDevTools.tsx:10-20`).
### The APK: no new Gradle build is needed
The debug APK of 18 December (`t-020-native-build`, SHA-256 starts `d16199b9a8896b4a`) fits (P): every package version in `package-lock.json` is the same then and
now; it has `RECORD_AUDIO`, cleartext for debug, the link scheme and all four ABIs. One Android setting differs: it still has `allowBackup=true` (changed in #100). That
does not affect sound, and the stored sign-in belongs to a database that is dropped. An agent copies it to `projects/yaarian/data/` before the phones arrive.
Build again only if the install is refused or a native package changes, with `-Pandroid.builder.sdkDownload=false` (D-013, D-014).

## 4. The proofs
**What is measured, and by whom.** The harness prints one line every 5 s and at each change of phase, `YHARNESS1 {…}`, with fixed words and numbers only. It reaches the
computer through `adb logcat`, tag `ReactNativeJS`. The script takes only lines that pass a strict schema and drops the rest unread.

| Fact | Source |
|---|---|
| Transport, sending | `readPublishTransport()` (`sdkMediaRoom.ts`) |
| Transport, receiving | the remote track's `getRTCStatsReport()` (`livekit-client/src/room/track/RemoteTrack.ts:76`) through `readSelectedTransport` (`liveKitStats.ts`) |
| Bytes each way | the sum over ALL candidate pairs, never only the selected one; a sum that falls makes that window unknown |
| Sound arrives | growth of the received audio energy; plus the person's tap "I hear the other side", in the first and the last minute |
| Microphone on or off | `adb shell dumpsys audio`: a recording entry of our app that is not silenced |
| Earpiece | the same dump: communication mode, speaker off; plus the person's ear |

**PASS, for one 5-minute call (60 readings on each phone):**
1. The call stays connected for 300 s. A lost connection ends the call (D-280) and this attempt is FAIL. Two failed attempts: stop and report.
2. At least 48 of 60 readings in each direction are known, and every known one is `tcp`, port 17881. Null means unknown: it is neither good nor bad.
   One known reading that differs: FAIL. Fewer than 48 known: UNKNOWN, which is not PASS.
3. Bytes grow in both directions in every 15-second window, and both "I hear the other side" taps are there on each phone.
4. During the call each phone shows our recording entry, communication mode and speaker off. A dump that the parser does not understand is UNKNOWN.
5. **End:** on both phones, within 5 s of the tap, no recording entry and normal audio mode, and the call has ended. The dump is read every 0.5 s. The limit in the
   script is 4.5 s, because the line that reports the tap arrives a little late.
6. **Block:** the same in a second call; afterwards the server refuses a new call.
7. The microphone is still off 10 s after each call.

- **Proof A** (one phone): `scripts/phone-tone-peer.ts` signs in with the same `ApiClient` and `pairing.ts`, calls the phone, and the person accepts. It plays a 400 Hz tone,
  as `e2e-media.ts` does. The person hears it at the earpiece; the peer measures the level of what the phone sends while the person counts aloud and while they are
  silent. The two must differ clearly. Order: two short calls (End from each side), the 5 minutes, and last a call with Block, because Block ends the friendship.
- **Proof B** (two phones): 5 minutes, End, then a second call with Block. Only after proof A has passed.
- **Also noted, not part of PASS:** time from Accept to the first sound; whether our own Android log names a local track id (F-T-039-107: count only, no text kept);
  the microphone after three calls in a row (F-T-039-108); how long the start and stop of the sound session take against the 2-second limit of D-272.

## 5. Slices, tests first
At most about 400 changed lines each; Helium implements (D-237, D-281); Opus and Astra review each as if critical.

| Slice | Content | First red tests |
|---|---|---|
| **S4.1** app, entry and pairing | `index.ts`, `screens` prop, `dev/CallHarness.tsx` (Start), `dev/pairing.ts` | the three bundle tests of section 1; order guard, globals, root also with the harness; pairing with fakes: lost event, two others, refused warm-up, denied microphone, sign-out in the middle |
| **S4.2** app, the call | `dev/HarnessCall.tsx`, `dev/harnessNative.ts`, `dev/harnessStats.ts`, `dev/harnessLine.ts` | the runtime is shared with `CallLayer`; the switches are still `false`; nothing in `dev/` accepts a call; bytes over all pairs, a falling sum, null; a line refuses any unknown field |
| **S4.3** computer, start and stop | `phone-call-test.ts` steps 1 to 6 and 8, options for `withBackend` | with doubles for adb and docker: a failure at each step runs step 8 for exactly what was started; a list of every adb and docker verb allowed; no serial, token or key in any output |
| **S4.4** computer, measuring | `dumpsys` parser, verdict, `phone-tone-peer.ts`, `--rehearse` | the verdict for each PASS rule, with one reading wrong each time; an unknown dump is UNKNOWN; a silent phone fails proof A |

S4.1 and S4.3 can be built at the same time. S4.2 follows S4.1, and S4.4 follows S4.3 and the line format of S4.2.
Existing tests that change: `releaseBundle.test.ts` and `entryPoint.test.ts` get cases. `privacy.test.ts` ("never logs") scans `src/` and `App.tsx` only: it gets a rule
that in `app/dev/` only `harnessLine.ts` may log. No assertion gets weaker.

**Proven before the phones arrive:** absence from the release bundle; pairing, warm-up, consent and call against the real backend and the real TCP-only LiveKit, with
two Node peers (`--rehearse`; the second accepts, as `e2e-consent-call.ts` does today); start, stop and every failure path; the verdict rules.
**Only a phone can show:** USB into WSL, WebRTC reaching 127.0.0.1 through `adb reverse`, microphone, earpiece, and what `dumpsys` looks like there.

## 6. Security and privacy
- On the phone, both tokens stay in the app's own code; the harness and the script never hold them. The tone peer has its own sign-in and keeps it in memory only.
- Kept: a small report under `data/` (git-ignored) with time, commit, Android version, API level, verdict and numbers. Never kept: serial, phone model, handle, account or
  call id, IP address, raw `logcat`, raw `dumpsys` (it names Bluetooth devices and other apps). The phones are called 1 and 2.
- Serials live in memory only and are passed to `adb` as arguments. Error text of `adb` can contain one, so it is replaced by a fixed text.
- The harness shows no handle (the overlay falls back to "Your friend", `CallLayer.tsx:15`). No screenshots are taken.
- `ws://` and `http://` only to 127.0.0.1 over USB, only with `__DEV__` (`liveKitSignaling.ts`, `signalingOrigin`). Nothing listens on the local network.
- The LiveKit log is saved and searched for tokens by `phone-test-livekit.sh stop`; its warning is passed on.

**Where PROJECT.md needs a word:**
- *Join check (D-004).* The phone LiveKit sends no webhook, so the backend's check of each join is not exercised. Configuration allows that in development and
  test only (`backend/config.ts:57, 77-81`). S4 therefore proves End and Block, not the join check. It must not be reported as if it did.
- *Deletion.* Step 8 drops the database that this run created. `test:e2e` already does that (`e2e-backend.ts:118`), but the orchestrator should confirm that it
  covers this script. Otherwise the database stays and its name is printed.
- *No device data in a log line.* Android version and API level go into the local report only, never into the app's log or to the server.

## 7. Risks, and what only the human can answer
1. **WebRTC on Android may not reach 127.0.0.1 over TCP (S, the largest).** S0 proved it for Node peers only. Android's WebRTC works from the network interfaces it finds.
   Proof A shows it in its first call. If it fails, report it; do not work around it inside this slice.
2. **USB into WSL (S).** The driver parts are here, but no phone was tried. Trying section 3 is worth doing first, before any slice is finished.
3. **`dumpsys audio` differs between Android versions and makers (S).** The parser is written against documented words and corrected once with the real phones. Until then: UNKNOWN.

**Questions for the human:**
1. Are both phones Android with an earpiece, and may the test app be installed on them? (The script reads the versions. No headset is needed; is there a wired one for later?)
2. Will you do the two protected steps yourself: the administrator `usbipd bind` for each phone, and the `sudo` rule in WSL?
3. Who holds the second phone in proof B? One person walking between two rooms is enough, but slower.
