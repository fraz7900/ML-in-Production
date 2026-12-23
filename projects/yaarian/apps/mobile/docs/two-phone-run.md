# Two-phone native audio run (T-020 Phase 2, M1-P.1b and M1-P.2)

A checklist for the human or operator, about 30 to 60 minutes with two Android phones on USB. Every step has an
observable yes/no pass criterion. Build facts come from `native-build.md`; rules come from `PROJECT.md`.
Do not record device names, serial numbers, phone numbers, hostnames or IP addresses anywhere you save results.

## Open items for the orchestrator (resolve BEFORE the run; O-1 and O-3 config added by `infra/docker-compose.two-phone.yml`, runtime not verified)

| ID | Item | Why it blocks or risks the run |
| --- | --- | --- |
| O-1 | **Config resolved by `infra/docker-compose.two-phone.yml` (runtime not verified).** The base `infra/docker-compose.yml` stays unchanged for CI and other tests. The override sets `rtc.node_ip: "127.0.0.1"`, `rtc.use_external_ip: false` and `--node-ip 127.0.0.1` so LiveKit advertises `127.0.0.1` instead of the Docker bridge address. | Without the override, signalling connects but ICE to the advertised candidate fails: no audio (step 8 fails). Still to verify during the run. |
| O-2 | The app has no consent toggle, call, ring or in-call audio UI yet (`NotYet.tsx` says calls arrive with T-018 and T-015). Steps 6 to 13 need a minimal dev-only flow. | Steps 6 to 13 cannot be run from the current screens; the run is BLOCKED there. |
| O-3 | **Config resolved by `infra/docker-compose.two-phone.yml` (runtime not verified).** The override sets `rtc.force_tcp: true` and `rtc.tcp_port: 7881` (LiveKit v1.14.1 `mediatransportutil` `rtcconfig.RTCConfig.ForceTCP`, which skips UDP4/UDP6) and omits the UDP 7882 port mapping, so LiveKit offers ICE/TCP 7881 only. | Still to measure in step 8: whether both phones connect over ICE/TCP 7881, accept-to-first-audio time, and whether it exceeds the 15 s `peerConnectionTimeout`. |
| O-4 | `android.package` is still Expo's placeholder (`com.anonymous.yaarian`); fine for local installs only. | Informational. |
| O-5 | The compose LiveKit publishes host ports from `YAARIAN_LK_PORT` / `YAARIAN_LK_TCP`, but LiveKit always advertises container port 7881 for ICE-TCP. The helper maps phone `7881` to `YAARIAN_LK_TCP`, so a non-default host TCP port works. The backend `LIVEKIT_URL` is used both by the backend and by the phone, so signalling stays on 7880 (the helper refuses another `YAARIAN_LK_PORT`, and the room probe uses 7880). | Avoid per-worktree port offsets for LiveKit signalling during this run. |
| O-6 | Step 8 needs the transport and remote port of the selected media candidate pair on each phone. The dev-only flow of O-2 should print only those two values (from the peer connection `getStats()` selected candidate pair), never addresses. | Without it step 8 is BLOCKED, never PASS. |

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

The override publishes the same host ports (7880, 7881) as the shared LiveKit, so the two cannot run together. The run
therefore swaps only LiveKit: Postgres and Redis stay in the shared project `yaarian` and are never recreated, the
shared `livekit` service is stopped (not removed), and LiveKit starts from both files in its own project
`yaarian-two-phone`. Every Compose command here names its project with `-p`, so an exported
`COMPOSE_PROJECT_NAME` has no effect. A plain `up` of the base file can then never recreate or undo the run (it fails
on the busy ports instead). Anyone using the shared LiveKit loses it until step 14, so reserve the stack first.
**However the run ends, once section B step 3 has run (it did not print REFUSED), always do step 14.**
**Not verified:** this command sequence has not been run; review ran only the override on its own.

```bash
npm ci --ignore-scripts
npm run build:shared
# 1. Start Postgres and Redis of the shared project if needed; never recreate existing ones.
docker compose -p yaarian -f infra/docker-compose.yml up -d --no-recreate postgres redis
docker compose -p yaarian -f infra/docker-compose.yml port postgres 5432
docker compose -p yaarian -f infra/docker-compose.yml port redis 6379
```

Go on only if the last two commands print `127.0.0.1:5432` and `127.0.0.1:6379` (or `127.0.0.1:` plus the
port in the backend's `DATABASE_URL` / `REDIS_URL`). Anything else: stop here.

Run step 2 on its own and read its output before going on:

```bash
# 2. Is the shared LiveKit running? A container id means yes, no id means no. The last line must be "exit 0".
docker compose -p yaarian -f infra/docker-compose.yml --profile media ps --status running -q livekit; echo "exit $?"
```

Write "shared LiveKit running: yes/no" in your notes; step 14 needs it. Write this down on the first pass only; never
change yes to no (after step 3 the command prints no id because this run stopped the container).

```bash
# 3. Stop only the shared LiveKit (frees 7880 and 7881), and only while no yaarian-two-phone container exists.
if used="$(docker ps -a -q --filter label=com.docker.compose.project=yaarian-two-phone)" && [ -z "$used" ]; then
  docker compose -p yaarian -f infra/docker-compose.yml --profile media stop livekit
  # 4. Start LiveKit from both files in its own project.
  docker compose -p yaarian-two-phone -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml --profile media up -d --no-deps livekit
else
  echo "REFUSED: a yaarian-two-phone container exists, or docker failed; LiveKit was not touched"
fi
```

**REFUSED** means another run, or a leftover of one, owns that project: stop here and do not do step 14. Its owner
removes it with the two-phone commands of step 14.

```bash
DEPLOY_ENV=development LIVEKIT_URL=ws://127.0.0.1:7880 npm run dev -w @yaarian/backend
```

Use the default ports (backend 3000, LiveKit 7880/7881, Metro 8081; the two-phone override omits UDP 7882). To override one, keep the phone side fixed
(3000, 7881, 8081) and set the matching host value: `PORT` for the backend with `YAARIAN_BACKEND_PORT` for the helper
(and `EXPO_PUBLIC_API_URL` stays `http://127.0.0.1:3000` on the phone), the Metro `--port` with `YAARIAN_METRO_PORT`,
and `YAARIAN_LK_TCP` for the host RTC TCP port (set it to the same value in T1 and T3). LiveKit signalling stays on 7880 everywhere (O-5). Set LiveKit
API key and secret only if the backend README says they are not defaulted for development; never put real secrets in
notes or results.

The backend stays in the foreground of T1, so run the Pass 1 and Pass 2 commands in T3, from `projects/yaarian/`.

Pass 1 (stack): `curl -fsS http://127.0.0.1:3000/health` succeeds; `docker compose -p yaarian -f infra/docker-compose.yml ps postgres redis`
shows both healthy; and `docker compose -p yaarian-two-phone -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml --profile media ps livekit`
shows livekit healthy (wait for it; the health check runs every 10 s).

Pass 2 (override applied, yes/no; do this before section D). Healthy services are equally true without the override, so check the running container itself:

```bash
LK="$(docker ps -q --filter label=com.docker.compose.project=yaarian-two-phone --filter label=com.docker.compose.service=livekit --filter health=healthy)"
docker inspect --format '{{range .Config.Env}}{{println .}}{{end}}' "$LK" | grep -c -x -F 'LIVEKIT_CONFIG={"rtc":{"tcp_port":7881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
docker inspect --format '{{json .Config.Cmd}}' "$LK" | grep -c -F '"--node-ip","127.0.0.1"'
docker port "$LK"
```

Never print the `docker inspect` output without the `grep -c`: it holds the development key.
YES only if `$LK` is exactly one container id, the two counts are `1` and `1`, and `docker port` prints exactly
`7880/tcp -> 127.0.0.1:7880` and `7881/tcp -> 127.0.0.1:7881` (or your `YAARIAN_LK_TCP`), nothing else.
Anything else (an empty `$LK`, an error, a `0`, another port line) means the override is not applied: record BLOCKED and
stop; do not go on to section D, but do step 14.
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

The helper reverses, per phone: backend 3000, LiveKit signalling 7880, LiveKit RTC TCP (phone 7881 to host
`YAARIAN_LK_TCP`) and Metro 8081. It refuses a run unless the LiveKit container is healthy and publishes exactly 7880
and 7881 (or `YAARIAN_LK_TCP`) on loopback. It also refuses when any of those four phone ports already has a reverse
rule (run `--clear` first if it is from an earlier run), so every rule on them afterwards was created by this script and
`--clear` removes only those. It does not reverse UDP 7882 on purpose, so audio must use the TCP fallback. Signalling stays
`ws://127.0.0.1:7880` on the phone (loopback, development only). `--localhost` keeps Metro on loopback so nothing is
served on the LAN. On each phone open the dev client, choose to enter a URL manually and type
`http://127.0.0.1:8081`; it reaches Metro through the reverse rule.

Pass: the helper exits 0 and prints OK for both phones; Metro prints no LAN address; the dev client on each phone loads
the app from `http://127.0.0.1:8081`.

## E. The flow

Use two different pseudonymous handles that satisfy the app's handle rule (letters, digits and underscore only):
phone A = "alice_test", phone B = "bob_test". Grant the microphone permission when asked. Keep both signed in for the whole
run. Record the time of each step in the results template. Steps 12 and 13 use the room probe below.

Room probe (T3, from `projects/yaarian/services/backend/`; prints only a count, never names). Read the development key
pair written in `infra/docker-compose.yml` with `read -rs`; the second command hands it to that one `node` process only,
and neither value enters the shell history:

```bash
read -rs -p "LiveKit key: " LK_KEY; echo; read -rs -p "LiveKit secret: " LK_SECRET; echo; export -n LK_KEY LK_SECRET
LK_KEY="$LK_KEY" LK_SECRET="$LK_SECRET" node -e "import('livekit-server-sdk').then(async (m) => { const c = new m.RoomServiceClient('http://127.0.0.1:7880', process.env.LK_KEY, process.env.LK_SECRET); console.log('rooms:', (await c.listRooms()).length); })"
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
| 8 | Two-way audio: A speaks 10 s, then B speaks 10 s; then read the selected candidate pair on both phones (O-6) and note only its transport and remote port. | PASS needs clear voice both ways AND evidence on both phones (A and B) that the selected pair is ICE/TCP with remote port 7881. FAIL if either phone shows UDP or another port. BLOCKED if evidence is missing on either phone. Record time from accept to first audio and whether it exceeded 15 s. |
| 9 | End the step 8 call with A's end control (hang up) so no call stays open. Then revoke the microphone permission for the app on B in system settings, A calls B again and B accepts. | The app asks B for the permission; if denied it shows a clear message and publishes no audio; granting it makes audio work. When done, end this call too. |
| 10 | Audio routing: call again from A (B accepts, permission granted). On A toggle earpiece and speaker twice. | Audio moves to the selected output each time within 2 s and the in-app indicator matches; B hears no echo loop. |
| 11 | Interruption: on B, receive an ordinary phone call or play a media app, then end it (or lock the screen for 30 s and unlock). First confirm A actually stopped hearing B. | Credit recovery only if the interruption was observed (A lost B's audio) and audio resumes within 10 s. If the call ends cleanly instead, record that and call again from A so a live two-way call exists for step 12. The app does not freeze. |
| 12 | End: A ends the live call. Check each phone separately, then probe the room. | Immediately (at once, within 1 s) on each phone, judged per phone and apart from the other: its microphone stops (no mic indicator) and it leaves the room; the peer leaves within 3 s. Then room probe: `rooms: 0` within 65 s. A room still listed after 65 s is recorded PENDING, which withholds PASS. |
| 13 | Block: A calls B again, B accepts, then A blocks B during the call. | Immediately (at once) A's phone stops its microphone and leaves; B's phone does the same within 5 s; the friendship and consent disappear on both; a new friend request from B to A is refused; A cannot call B. Then room probe: `rooms: 0` within 65 s, else PENDING. |
| 14 | Cleanup: from `projects/yaarian/apps/mobile/` run `bash scripts/two-phone-run.sh --clear "$A" "$B"` (only if the section D helper got as far as its `adb reverse (TCP only)` step; otherwise this run added no rules; use the same `YAARIAN_*` values as in section D); stop Metro (T2) and the backend (T1); from `projects/yaarian/`, and only if section B step 3 did not print REFUSED, run `docker compose -p yaarian-two-phone -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml --profile media stop livekit` and `docker compose -p yaarian-two-phone -f infra/docker-compose.yml -f infra/docker-compose.two-phone.yml --profile media rm --force livekit` (they remove only the container this run created), then, only if you noted in section B that the shared LiveKit was running, `docker compose -p yaarian -f infra/docker-compose.yml --profile media start livekit` (it starts the stopped shared container and never recreates it; Postgres and Redis are left running, even if this run started them). Not verified: this sequence has not been run. | The helper reports this run's mappings removed on both phones and leaves any other reverse rules in place; the two-phone LiveKit is stopped and removed and, if it was running before, the shared LiveKit answers on `http://127.0.0.1:7880` again. |

Failure rule: if a step fails, note the step number, the symptom and the first error text (no hostnames, IPs or serials),
then stop after two failed attempts at that step and continue with the next independent step only if it does not
depend on it. However the run ends, once section B step 3 has run (it did not print REFUSED), always do step 14.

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
Overall: PASS only if steps 1 to 14 are all PASS (including step 8 ICE/TCP 7881 on both phones) / FAIL / BLOCKED / PENDING
Problems and proposed config changes (no hostnames, IPs, serials or numbers):
```
