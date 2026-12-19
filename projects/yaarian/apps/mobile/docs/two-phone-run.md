# Two-phone native audio run (T-020 Phase 2, M1-P.1b and M1-P.2)

A checklist for the human or operator, about 30 to 60 minutes with two Android phones on USB. Every step has an
observable yes/no pass criterion. Build facts come from `native-build.md`; rules come from `PROJECT.md`.
Do not record device names, serial numbers, phone numbers, hostnames or IP addresses anywhere you save results.

## Open items for the orchestrator (resolve BEFORE the run; this PR changes none of them)

| ID | Item | Why it blocks or risks the run |
| --- | --- | --- |
| O-1 | `infra/docker-compose.yml` LiveKit has no `--node-ip`; it advertises the Docker bridge address. Needed: add `--node-ip 127.0.0.1` to the `livekit` command (or `rtc.node_ip: 127.0.0.1` in `LIVEKIT_CONFIG`). | Without it, signalling connects but ICE to the advertised candidate fails: no audio (step 8 fails). |
| O-2 | The app has no consent toggle, call, ring or in-call audio UI yet (`NotYet.tsx` says calls arrive with T-018 and T-015). Steps 6 to 12 need a minimal dev-only flow, or can be driven by REST calls to the backend plus a dev-only call screen. | Steps 6 to 12 cannot be run from the current screens. |
| O-3 | Expect ICE to try the advertised UDP candidate (`127.0.0.1:7882/udp`) first, which cannot work over `adb reverse`, then fall back to TCP 7881. If connection takes longer than the 15 s `peerConnectionTimeout`, a server setting that disables UDP (verify the name against LiveKit v1.14.1 docs) or a client `rtcConfig` change is needed. | Step 8 timing. The run measures it. |
| O-4 | `android.package` is still Expo's placeholder (`com.anonymous.yaarian`); fine for local installs only. | Informational. |
| O-5 | The compose LiveKit publishes host ports from `YAARIAN_LK_PORT` / `YAARIAN_LK_TCP`, but LiveKit always advertises container port 7881 for ICE-TCP. The helper maps phone `7881` to `YAARIAN_LK_TCP`, so non-default host ports work for TCP. The backend `LIVEKIT_URL` is used both by the backend and by the phone, so use one signalling port that works in both places (the default 7880 is simplest). | Avoid per-worktree port offsets for LiveKit signalling during this run. |

If O-1 or O-2 are unresolved, record the run as BLOCKED at the named step; do not improvise config.

## A. Prerequisites

- Two Android phones (developer options and USB debugging on, USB authorisation accepted), two USB cables.
- Toolchain per `native-build.md`: JDK 17 (`JAVA_HOME`), Android SDK (`ANDROID_HOME`) with build-tools 36.0.0 and 37.0.0, CMake 3.22.1, `adb` on `PATH`, Docker, Node 24.
- Nothing is installed or downloaded by these steps. If a component is missing, stop and report its name (D-013, D-014).
- Both phones and this computer need no shared Wi-Fi: all traffic goes over `adb reverse`.

Pass: `adb devices` lists exactly two phones as `device` (not `unauthorized`).

## B. Start the stack (from `projects/yaarian/`)

```bash
npm ci
npm run build:shared
docker compose -f infra/docker-compose.yml --profile media up -d      # needs O-1 applied
DEPLOY_ENV=development LIVEKIT_URL=ws://127.0.0.1:7880 npm run dev -w @yaarian/backend
```

Use the default compose ports (backend 3000, LiveKit 7880/7881/7882). Set LiveKit API key and secret only if the backend
README says they are not defaulted for development; never put real secrets in notes or results.

Pass: `curl -fsS http://127.0.0.1:3000/health` succeeds and `docker compose -f infra/docker-compose.yml --profile media ps`
shows postgres, redis and livekit healthy.

## C. Build and install the dev client on both phones

```bash
export JAVA_HOME=~/.local/jdk/jdk-17.0.21.1+2
export ANDROID_HOME=~/Android/Sdk
cd apps/mobile
npx expo prebuild --platform android --no-install
cd android
./gradlew assembleDebug -Pandroid.builder.sdkDownload=false -PreactNativeArchitectures=arm64-v8a --console=plain
```

`-PreactNativeArchitectures=arm64-v8a` assumes arm64 phones (not measured in phase 1; drop it for the 4-ABI build if
install fails with an ABI error). `expo prebuild` rewrites `apps/mobile/app.json`; do not commit that change.
Install on each phone (serials are shell variables, never written to files):

```bash
APK=app/build/outputs/apk/debug/app-debug.apk
adb -s "$A" install -r "$APK"
adb -s "$B" install -r "$APK"
```

Pass: the build prints BUILD SUCCESSFUL with no `Installing` line (no SDK download); both installs print `Success`;
the Yaarian dev client icon appears on both phones.

## D. Reverse ports and Metro

From `projects/yaarian/apps/mobile/`:

```bash
bash scripts/two-phone-run.sh --check-only "$A" "$B"   # prerequisites only
bash scripts/two-phone-run.sh "$A" "$B"                # prerequisites, then adb reverse on both phones
EXPO_PUBLIC_APP_ENV=development npx expo start --dev-client
```

The helper reverses, per phone: backend 3000, LiveKit signalling 7880, LiveKit RTC TCP (phone 7881 to host
`YAARIAN_LK_TCP`) and Metro 8081. It does not reverse UDP 7882 on purpose, so audio must use the TCP fallback.
Signalling stays `ws://127.0.0.1:7880` on the phone (loopback, development only).

Pass: helper exits 0 and prints OK for both phones; `adb -s "$A" reverse --list` shows the four rules (do not paste
its output into results); opening the dev client on each phone loads the app from Metro.

## E. The flow

Use two different handles, one per phone (phone A = "alice-test" style, phone B = "bob-test" style; pseudonyms only).
Grant the microphone permission when asked. Record the time of each step in the results template.

| # | Step | Pass (yes/no) |
| --- | --- | --- |
| 1 | Register on both phones (adult declaration, terms, handle). | Both reach the signed-in screens; no error banner. |
| 2 | Finish profile setup on both. | Both profiles save; each phone can find the other in Discovery by interest or language. |
| 3 | A sends a friend request (fixed prompt only); B accepts. | A and B each show the other under Friends; no message was possible before acceptance. |
| 4 | Warm up: exchange at least 5 messages each (or, if the server config allows, wait 24 h with one message each; the 5-each route is the quick one). | The chat shows all 10 messages on both phones. |
| 5 | Before warm-up check (do this before step 4 completes): try consent. | The server refuses with `not_warmed_up`. After step 4 the same action succeeds. |
| 6 | Mutual consent: A turns consent on; B does not yet. Then B turns it on. | A never sees B's toggle until both are on; after both on, call is enabled on both. |
| 7 | A calls B. B's phone rings. B accepts. | B is notified within 5 s of A starting the call; accepting takes both phones to the in-call state; no call to a non-friend is possible anywhere. |
| 8 | Two-way audio: A speaks 10 s, then B speaks 10 s. | The other phone plays the voice clearly both ways. Record time from accept to first audio, and whether it exceeded 15 s. |
| 9 | Microphone permission: on a fresh install (or after revoking mic permission in system settings), start a call on that phone. | The app asks for the permission and, if denied, shows a clear message and does not publish audio; granting it makes audio work. |
| 10 | Audio routing: on A toggle earpiece and speaker twice. | Audio moves to the selected output each time within 2 s and the in-app indicator matches; B hears no echo loop. |
| 11 | Interruption: on B, receive an ordinary phone call or play a media app, then end it (or lock the screen for 30 s and unlock). | Call audio resumes after the interruption within 10 s, or the call ends cleanly with a message; the app does not freeze. |
| 12 | End: A ends the call. | Both phones leave the call within 3 s, microphones stop (no mic indicator on either phone), and the room is gone (backend shows no cleanup warning `room_cleanup_stuck`). |
| 13 | Second call, then block: A calls B again, B accepts, then A blocks B during the call. | The call ends on both phones within 5 s, mic indicator off on both, the friendship and consent disappear on both, a new friend request from B to A is refused, and A cannot call B. |
| 14 | Cleanup: run `bash scripts/two-phone-run.sh --clear "$A" "$B"`; stop Metro and the backend; `docker compose -f infra/docker-compose.yml --profile media down`. | The helper reports reverse rules removed on both phones and the stack stops. |

Failure rule: if a step fails, note the step number, the symptom and the first error text (no hostnames, IPs or serials),
then stop after two failed attempts at that step and continue with the next independent step only if it does not
depend on it.

## F. Results template (copy into the ledger; fill every row)

```text
T-020 Phase 2 results
Date:
Run by (role, not a name):
Branch / commit built (short SHA):
Android versions of phone A / phone B (major version only):
Orchestrator open items applied (O-1 yes/no, O-2 yes/no, O-3 yes/no):

Step 1  Register:                    PASS / FAIL / BLOCKED   notes:
Step 2  Profiles and discovery:      PASS / FAIL / BLOCKED   notes:
Step 3  Friend request and accept:   PASS / FAIL / BLOCKED   notes:
Step 4  Warm up:                     PASS / FAIL / BLOCKED   notes:
Step 5  Consent refused before warm-up (not_warmed_up): PASS / FAIL / BLOCKED   notes:
Step 6  Mutual consent:              PASS / FAIL / BLOCKED   notes:
Step 7  Ring and accept:             PASS / FAIL / BLOCKED   ring delay (s):
Step 8  Two-way audio:               PASS / FAIL / BLOCKED   accept-to-audio (s):   over 15 s? yes/no
Step 9  Microphone permission:       PASS / FAIL / BLOCKED   notes:
Step 10 Earpiece/speaker switch:     PASS / FAIL / BLOCKED   notes:
Step 11 Interruption:                PASS / FAIL / BLOCKED   interruption type, recovery time (s):
Step 12 End call, mic stops:         PASS / FAIL / BLOCKED   notes:
Step 13 Block during call:           PASS / FAIL / BLOCKED   end time on both phones (s):
Step 14 Cleanup:                     PASS / FAIL / BLOCKED   notes:

Audio path used (UDP or TCP fallback, from the LiveKit log or client stats), if known:
Perceived audio quality (1 to 5) A to B / B to A:
Any `room_cleanup_stuck` or `delivery_dropped` warning in the backend log: yes / no
Overall: PASS (steps 1 to 14 all PASS) / FAIL / BLOCKED
Problems and proposed config changes (no hostnames, IPs, serials or numbers):
```
