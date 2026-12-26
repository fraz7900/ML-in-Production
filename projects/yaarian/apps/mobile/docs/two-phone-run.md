# Two-phone native audio run (T-020 Phase 2, M1-P.1b and M1-P.2)

A checklist for the human or operator, about 30 to 60 minutes with two Android phones on USB. Every step has an
observable yes/no pass criterion. Build facts come from `native-build.md`; rules come from `PROJECT.md`.
Do not record device names, serial numbers, phone numbers, hostnames or IP addresses anywhere you save results.

## Open items for the orchestrator (resolve BEFORE the run; O-1 and O-3 config added by `infra/docker-compose.two-phone.yml`, runtime not verified)

| ID | Item | Why it blocks or risks the run |
| --- | --- | --- |
| O-1 | **Config resolved by `infra/docker-compose.two-phone.yml` (runtime not verified).** The base `infra/docker-compose.yml` stays unchanged for CI and other tests. The override sets `rtc.node_ip: "127.0.0.1"`, `rtc.use_external_ip: false` and `--node-ip 127.0.0.1` so LiveKit advertises `127.0.0.1` instead of the Docker bridge address. | Without the override, signalling connects but ICE to the advertised candidate fails: no audio (step 8 fails). Still to verify during the run. |
| O-2 | The app has no consent toggle, call, ring or in-call audio UI yet (`NotYet.tsx` says calls arrive with T-018 and T-015). Steps 6 to 13 need a minimal dev-only flow. | Steps 6 to 13 cannot be run from the current screens; the run is BLOCKED there. |
| O-3 | **Config resolved by `infra/docker-compose.two-phone.yml` (runtime not verified).** The override sets `rtc.force_tcp: true` and `rtc.tcp_port: 17881` (LiveKit v1.14.1 `rtcconfig.RTCConfig.ForceTCP`, skipping UDP) and omits UDP 7882, so LiveKit offers ICE/TCP 17881 only. | Still to measure in step 8: whether both phones connect over ICE/TCP 17881, accept-to-first-audio time, and whether it exceeds the 15 s `peerConnectionTimeout`. |
| O-4 | `android.package` is still Expo's placeholder (`com.anonymous.yaarian`); fine for local installs only. | Informational. |
| O-5 | Fixed ports: signalling `17880` (`127.0.0.1:17880:7880`) and ICE/TCP `17881` (`127.0.0.1:17881:17881`) run beside the shared LiveKit on 7880/7881. LiveKit advertises its container port, so `rtc.tcp_port` is 17881 too. No `YAARIAN_LK_*` variables are used. | Avoid changing the two-phone LiveKit ports during this run. |
| O-6 | Step 8 needs the transport and remote port of the selected media candidate pair on each phone. The dev-only flow of O-2 should print only those two values (from `getStats()` selected candidate pair), never addresses. | Without it step 8 is BLOCKED, never PASS. |

If O-2 or O-6 are unresolved, or if the override for O-1/O-3 is not used, record the run as BLOCKED at the named step; do not improvise config.

## A. Prerequisites

- Two Android phones (developer options and USB debugging on, USB authorisation accepted), two USB cables.
- Toolchain per `native-build.md`: JDK 17 (`JAVA_HOME`), Android SDK (`ANDROID_HOME`) with build-tools 36.0.0 and 37.0.0, CMake 3.22.1, `adb` on `PATH`, Docker, Node 24. Use the `JAVA_HOME` and `ANDROID_HOME` your shell already has.
- Use a clean checkout of the branch under test. These steps install no SDK component and no system tool. They do install locked npm packages (`npm ci` replaces `node_modules/`), Compose may pull images, and Section C installs the APK on both phones. If an SDK component is missing, stop and report its name (D-013, D-014).
- All traffic between the phones and this computer goes over USB (`adb reverse`); no shared Wi-Fi is used.
- Three terminals: T1 for Compose and the backend, T2 for Metro (foreground), T3 for the commands you type.

Pass: `adb devices` lists exactly two phones as `device` (not `unauthorized`).

In T3, set the phone ids privately (shell variables only, not exported, never in notes or results; pass them as quoted `"$A"` and `"$B"`):

```bash
read -rs -p "Phone A id: " A; echo; read -rs -p "Phone B id: " B; echo; export -n A B; set +x
```

## B. Start the stack (T1, from `projects/yaarian/`)

The two-phone LiveKit runs beside the shared stack in its own Compose project `yaarian-two-phone` on host ports
`17880` (signalling) and `17881` (ICE/TCP). Every Compose command names its project with `-p`, so an exported
`COMPOSE_PROJECT_NAME` has no effect. **Shared services (`yaarian`: Postgres, Redis, and any shared LiveKit) are
only read** — never stopped, started, restarted, recreated, or removed. If Postgres or Redis are not running, ask
the stack owner to start them. **Not verified:** this command sequence has not been run on real containers.

```bash
npm ci --ignore-scripts
npm run build:shared
# 1. Read-only check: shared Postgres and Redis answer on loopback.
docker compose -p yaarian -f infra/docker-compose.yml port postgres 5432
docker compose -p yaarian -f infra/docker-compose.yml port redis 6379
```

Go on only if those commands print `127.0.0.1:5432` and `127.0.0.1:6379` (or `127.0.0.1:` plus the port in the
backend's `DATABASE_URL` / `REDIS_URL`). Anything else: stop here.

```bash
# 2. Refuse if a yaarian-two-phone container is already running; a stopped leftover is replaced by up.
if running="$(docker ps -q --filter label=com.docker.compose.project=yaarian-two-phone)" && [ -z "$running" ]; then
  docker compose -p yaarian-two-phone -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml --profile media up -d --no-deps livekit
  LK_ID="$(docker ps -q --no-trunc --filter label=com.docker.compose.project=yaarian-two-phone --filter label=com.docker.compose.service=livekit)"
  echo "LK_ID=$LK_ID"
else
  echo "REFUSED: a yaarian-two-phone container is already running, or docker failed"
fi
```

Note the printed `LK_ID` (full container ID) in your terminal; step 14 uses it to save the log and stop only this
run's container. **REFUSED** means another run is active (or Docker failed): stop here and do not do step 14.

Start the backend for this test with `LIVEKIT_URL=ws://127.0.0.1:17880` passed inline on the command below; the
shared backend configuration is not edited:

```bash
DEPLOY_ENV=development LIVEKIT_URL=ws://127.0.0.1:17880 npm run dev -w @yaarian/backend
```

To override the backend or Metro port, keep the phone side fixed (3000, 8081) and set `PORT` with
`YAARIAN_BACKEND_PORT`, or Metro `--port` with `YAARIAN_METRO_PORT`. LiveKit stays on 17880/17881 (O-5).

The backend stays in the foreground of T1, so run Pass 1 and Pass 2 in T3, from `projects/yaarian/`.

Pass 1 (stack): `curl -fsS http://127.0.0.1:3000/health` succeeds; `docker compose -p yaarian -f infra/docker-compose.yml ps postgres redis`
shows both healthy; and `docker compose -p yaarian-two-phone -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml --profile media ps livekit`
shows livekit healthy (wait for it; the health check runs every 10 s).

Pass 2 (override applied, yes/no; before section D): healthy services are equally true without the override, so check the running container itself:

```bash
LK="$(docker ps -q --filter label=com.docker.compose.project=yaarian-two-phone --filter label=com.docker.compose.service=livekit --filter health=healthy)"
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$LK" | grep -c -x -F 'LIVEKIT_CONFIG={"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
docker inspect --format '{{json .Config.Cmd}}' "$LK" | grep -c -F '"--node-ip","127.0.0.1"'
docker port "$LK"
```

Never print the `docker inspect` output without `grep -c`: it holds the development key.
YES only if `$LK` is one container id, the two counts are `1` and `1`, and `docker port` prints exactly
`7880/tcp -> 127.0.0.1:17880` and `17881/tcp -> 127.0.0.1:17881`, nothing else.
Anything else means the override is not applied: record BLOCKED, stop, and do step 14.
The helper in section D repeats this check and refuses to continue when it fails.

## C. Build and install the dev client on both phones (T3, from `projects/yaarian/`)

```bash
cd apps/mobile
npx expo prebuild --platform android --no-install
cd android
./gradlew assembleDebug -Pandroid.builder.sdkDownload=false -PreactNativeArchitectures=arm64-v8a --console=plain
adb -s "$A" install -r app/build/outputs/apk/debug/app-debug.apk
adb -s "$B" install -r app/build/outputs/apk/debug/app-debug.apk
```

`-PreactNativeArchitectures=arm64-v8a` assumes arm64 phones (not measured in phase 1; drop it for the 4-ABI build if
install fails with an ABI error). `expo prebuild` rewrites `apps/mobile/app.json`; do not commit that change.

Pass: the build prints BUILD SUCCESSFUL with no `Installing` line (no SDK download); both installs print `Success`;
the Yaarian dev client icon appears on both phones.

## D. Reverse ports and Metro

T3, from `projects/yaarian/apps/mobile/`:

```bash
bash scripts/two-phone-run.sh --check-only "$A" "$B"   # prerequisites only; changes nothing
bash scripts/two-phone-run.sh "$A" "$B"                # prerequisites, conflict check, then adb reverse on both phones
```

T2, from `projects/yaarian/apps/mobile/`:

```bash
EXPO_PUBLIC_APP_ENV=development npx expo start --dev-client --localhost --port 8081
```

The helper reverses, per phone: backend 3000, LiveKit signalling 17880, LiveKit ICE/TCP 17881 and Metro 8081.
It refuses unless the `yaarian-two-phone` LiveKit container is healthy and publishes exactly 17880 and 17881 on
loopback, and refuses if any of those four phone ports already has a reverse rule (run `--clear` first). It does not
reverse UDP 7882 on purpose. Signalling stays `ws://127.0.0.1:17880` on the phone. `--localhost` keeps Metro on
loopback. On each phone open the dev client and type `http://127.0.0.1:8081`.

Pass: the helper exits 0 and prints OK for both phones; Metro prints no LAN address; the dev client on each phone loads
the app from `http://127.0.0.1:8081`.

## E. The flow

Use two different pseudonymous handles that satisfy the app's handle rule (letters, digits and underscore only):
phone A = "alice_test", phone B = "bob_test". Grant the microphone permission when asked. Keep both signed in for the whole
run. Record the time of each step in the results template. Steps 12 and 13 use the room probe below.

Room probe (T3, from `projects/yaarian/services/backend/`; prints only a count, never names). Read the development key
pair written in `infra/docker-compose.yml` with `read -rs`; the second command hands it to that one `node` process only:

```bash
read -rs -p "LiveKit key: " LK_KEY; echo; read -rs -p "LiveKit secret: " LK_SECRET; echo; export -n LK_KEY LK_SECRET; set +x
LK_KEY="$LK_KEY" LK_SECRET="$LK_SECRET" node -e "import('livekit-server-sdk').then(async (m) => { const c = new m.RoomServiceClient('http://127.0.0.1:17880', process.env.LK_KEY, process.env.LK_SECRET); console.log('rooms:', (await c.listRooms()).length); })"
```

`rooms: 0` means the call's room is gone. `room_cleanup_stuck` is not a substitute: it fires only after 5 failed
attempts or 60 s, so a room can remain with no warning.

| # | Step | Pass (yes/no) |
| --- | --- | --- |
| 1 | Register on both phones (adult declaration, terms, handle). | Both reach the signed-in screens; no error banner. |
| 2 | Finish profile setup on both. | Both profiles save; each phone can find the other in Discovery by interest or language. |
| 3 | A sends a friend request (fixed prompt only); B accepts. | A and B each show the other under Friends; no message was possible before acceptance. |
| 4 | Before any message is sent, try to turn call consent on. | The server refuses with `not_warmed_up` on the phone that tries. |
| 5 | Warm up: exchange at least 5 messages each (the quick route; the alternative is 24 h with one message each). | The chat shows all 10 messages on both phones, and the consent action refused in step 4 now succeeds. |
| 6 | Mutual consent: A turns consent on; B does not yet. Then B turns it on. | A never sees B's toggle until both are on; after both on, calling is enabled on both. |
| 7 | A calls B. B's phone rings. B accepts. | B is notified within 5 s of A starting the call; accepting takes both phones to the in-call state; no call to a non-friend is possible anywhere. |
| 8 | Two-way audio: A speaks 10 s, then B speaks 10 s; then read the selected candidate pair on both phones (O-6) and note only its transport and remote port. | PASS needs clear voice both ways AND evidence on both phones (A and B) that the selected pair is ICE/TCP with remote port 17881. FAIL if either phone shows UDP or another port. BLOCKED if evidence is missing on either phone. Record time from accept to first audio and whether it exceeded 15 s. |
| 9 | End the step 8 call with A's end control (hang up) so no call stays open. Then revoke the microphone permission for the app on B in system settings, A calls B again and B accepts. | The app asks B for the permission; if denied it shows a clear message and publishes no audio; granting it makes audio work. When done, end this call too. |
| 10 | Audio routing: call again from A (B accepts, permission granted). On A toggle earpiece and speaker twice. | Audio moves to the selected output each time within 2 s and the in-app indicator matches; B hears no echo loop. |
| 11 | Interruption: on B, receive an ordinary phone call or play a media app, then end it (or lock the screen for 30 s and unlock). First confirm A actually stopped hearing B. | Credit recovery only if the interruption was observed (A lost B's audio) and audio resumes within 10 s. If the call ends cleanly instead, record that and call again from A so a live two-way call exists for step 12. The app does not freeze. |
| 12 | End: A ends the live call. Check each phone separately, then probe the room. | Immediately (at once, within 1 s) on each phone, judged per phone and apart from the other: its microphone stops (no mic indicator) and it leaves the room; the peer leaves within 3 s. Then room probe: `rooms: 0` within 65 s. A room still listed after 65 s is recorded PENDING, which withholds PASS. |
| 13 | Block: A calls B again, B accepts, then A blocks B during the call. | Immediately (at once) A's phone stops its microphone and leaves; B's phone does the same within 5 s; the friendship and consent disappear on both; a new friend request from B to A is refused; A cannot call B. Then room probe: `rooms: 0` within 65 s, else PENDING. |
| 14 | Cleanup: from `projects/yaarian/apps/mobile/` run `bash scripts/two-phone-run.sh --clear "$A" "$B"` (only if section D added rules; use the same `YAARIAN_BACKEND_PORT` / `YAARIAN_METRO_PORT` if set); stop Metro (T2) and backend (T1); from `projects/yaarian/`, only if section B step 2 did not print REFUSED and `LK_ID` is set, save its log to a git-ignored file under `data/` (`mkdir -p data && docker logs "$LK_ID" > data/two-phone-livekit.log 2>&1`), check it holds no token or key (`grep -Eic 'token|secret|devkey' data/two-phone-livekit.log`), then run `docker stop "$LK_ID"`. Nothing is removed. Not verified: this sequence has not been run on real containers. | The helper removes this run's mappings on both phones; the log is saved locally under `data/` (never committed or copied into results); only the noted container is stopped; shared services stay untouched. |

Failure rule: if a step fails, note the step number, the symptom and the first error text (no hostnames, IPs or serials),
then stop after two failed attempts at that step and continue with the next independent step only if it does not
depend on it. However the run ends, if section B step 2 started a container and noted `LK_ID`, always do step 14.

## F. Results template (copy into the ledger; fill every row)

```text
T-020 Phase 2 results
Date:
Run by (role, not a name):
Branch / commit built (short SHA):
Android versions of phone A / phone B (major version only):
Orchestrator open items applied (O-1 yes/no, O-2 yes/no, O-3 yes/no, O-6 yes/no):

Step 1  Register:                    PASS / FAIL / BLOCKED   notes:
Step 2  Profiles and discovery:      PASS / FAIL / BLOCKED   notes:
Step 3  Friend request and accept:   PASS / FAIL / BLOCKED   notes:
Step 4  Consent refused before warm-up (not_warmed_up): PASS / FAIL / BLOCKED   notes:
Step 5  Warm up:                     PASS / FAIL / BLOCKED   notes:
Step 6  Mutual consent:              PASS / FAIL / BLOCKED   notes:
Step 7  Ring and accept:             PASS / FAIL / BLOCKED   ring delay (s):
Step 8  Two-way audio + transport:   PASS / FAIL / BLOCKED   accept-to-audio (s):   over 15 s? yes/no
        Phone A selected pair: transport (tcp / udp / none) =   remote port =
        Phone B selected pair: transport (tcp / udp / none) =   remote port =
Step 9  Microphone permission:       PASS / FAIL / BLOCKED   notes:
Step 10 Earpiece/speaker switch:     PASS / FAIL / BLOCKED   notes:
Step 11 Interruption:                PASS / FAIL / BLOCKED   interruption type, audio loss observed yes/no, recovery time (s):
Step 12 End call:                    PASS / FAIL / BLOCKED / PENDING
        Phone A mic stop and leave (s):   Phone B mic stop and leave (s):   rooms count after end, and when:
Step 13 Block during call:           PASS / FAIL / BLOCKED / PENDING
        Phone A mic stop and leave (s):   Phone B mic stop and leave (s):   rooms count after block, and when:
Step 14 Cleanup:                     PASS / FAIL / BLOCKED   notes:

Perceived audio quality (1 to 5) A to B / B to A:
Any `room_cleanup_stuck` or `delivery_dropped` warning in the backend log: yes / no
Overall: PASS only if steps 1 to 14 are all PASS (including step 8 ICE/TCP 17881 on both phones) / FAIL / BLOCKED / PENDING
Problems and proposed config changes (no hostnames, IPs, serials or numbers):
```
