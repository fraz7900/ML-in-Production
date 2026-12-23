# T-039: dress rehearsal with stand-in phones (2026-12-23, 15:26 to 15:43 EST, head bc3d5623)

Result: **runs 1 to 6 as expected**, with the remarks below. Real Docker, LiveKit, backend, Postgres, Redis and Metro; the phones were
`data/rehearsal/bin/adb`. No phone, no real `adb`, no program file changed, no commit.

## Runs
| Step | Seen | As expected |
|---|---|---|
| 0 state before | see `state-before.md`: ordinary stack healthy, phone-test container exited, no `yaarian_e2e_*`, ports 3000/8081/17880/17881 free, no note | yes |
| 1 `--proof b` | step 1 at 0.6 s, 2 at 11.8, 3 at 13.3, 4 at 15.5, 5 at 16.3, 6 at 17.5 (both installs), then `waiting for Ctrl-C`. Stand-in called, no unsupported call | yes |
| 1 Metro | `HEAD` and `GET` manifest with the dev launcher's headers: 200. Bundle (`multipart/mixed`): 200, complete, 9 240 707 of 9 240 707 bytes, 1175 modules, **4.1 s cold** (run 2: 4.6 s), 0.1 s again. `Phone test`, `I hear the other side` and three more sentences and the four `dev/` modules are in it; harness switch `"1"`, API `http://127.0.0.1:3000`; no lazily loaded part; `node --check` passes; the 5 assets: 200 | yes |
| 1 backend | `/health` through each phone's mapping and directly: `{"ok":true}`. `e2e-harness-pairing.ts` with `YAARIAN_E2E_BASE_URL` set to this backend (unchanged): `PASS` in 3 s | yes |
| 1 LiveKit, listening | 17880 answers 200. Every TCP listener of the run is on 127.0.0.1. **Metro also has three UDP sockets on 0.0.0.0:5353** (surprise 1) | partly |
| 1 Ctrl-C | stop Metro, backend and database, LiveKit; prompt after 2.3 s. Both apps closed, all 8 mappings removed, no database, no process of the group, ports free, container exited, note `stopped: true` | yes |
| 2 second start | `waiting` at 15.5 s, no install | yes |
| 2 `kill -9` on the command | **nothing on the screen** (exit 137). Left: backend, Metro, LiveKit, database, 8 mappings, app open on both | yes |
| 2 start again | `Refused: a previous phone-test run has not finished stopping. Run: npx tsx scripts/phone-call-test.ts --stop` | yes |
| 2 `--stop` | `Stop Metro`, `Stop backend`, `Drop database`, `Stop LiveKit`, `Clean up a phone` twice, all `done`; 6.3 s; exit 0; nothing left | yes |
| 3a Ctrl-C twice, 4 s after step 1 | `Stopping on Ctrl-C ...`, `Already stopping; ...`, `Step 8: stop LiveKit ... done`; 0.9 s; container exited, also 15 s later; `--stop`: nothing to stop | yes |
| 3b Ctrl-C twice, 0.5 s after step 1 | the same; the container began running after the press and was stopped; 0.7 s; `--stop`: nothing to stop | yes |
| 4 LiveKit by hand, then the command | `Step 2: start LiveKit ... failed: another LiveKit run is active ... Stop it there with Ctrl-C or run: bash scripts/phone-test-livekit.sh stop`; exit 1 after 1.0 s; LiveKit untouched; `--stop` leaves it; stopped by hand | yes |
| 5 `--proof a`, one phone | `waiting` at 15.6 s; Ctrl-C: prompt after 4.0 s; nothing left | yes |
| Extra: one real call (on run 5's backend) | ring, accept, a room token for each, address `ws://127.0.0.1:17880`; the repo's `e2e-media.ts`: **sound both ways over TCP 17881**; after End a token is refused (403 `not_accepted`) | yes |
| 6 compare with 0 | ordinary containers: same ids and start times, 0 restarts; other exited containers unchanged; no `yaarian_e2e_*`; ports as before; no process of mine | yes |

Left behind: `projects/yaarian/data/phone-call-test.json` (`stopped: true`, new; the earlier run had none), six
`phone-test-livekit-20261223T*.log` there (owner only; 0 token lines in each; the one of run 5 is 1 MB), `/tmp/yaarian-phone-test-livekit.lock` and `.owner`,
and `data/rehearsal/` (kept until you have copied it).

Leaks: no serial, token, owner, salt, home path or address beyond 127.0.0.1 in any screen log or the note. No Metro log was written.
(The LiveKit script run by hand prints the full home path of its log.)

## What a person will see, in order (times of run 1, from Enter)
| At | Screen | What it does not say |
|---|---|---|
| 0.6 s | `Step 1: check phones ... done` | |
| 0.6 to 11.8 s | nothing | that LiveKit is starting |
| 11.8 to 16.3 s | steps 2, 3, 4, 5 `done` | |
| 17 s | `Installing the app on phone 1. This can take some minutes, and the phone may ask you to allow it.`, then phone 2 (first run only; the real 227 MB take far longer than the stand-in) | |
| then | `Step 6: prepare app ... done`, `Step 7: watch and measure ... waiting for Ctrl-C (not measured yet)` | **that it is ready, and to tap Start on both phones** |
| app loads | nothing on the computer; the first build took 4 to 5 s here, plus the transfer | a failed load shows only on the phone |
| Ctrl-C | `Stopping on Ctrl-C ...`, `Step 7: not measured yet (exiting non-zero so it is not read as PASS).` | that this is normal |
| + 1 to 4 s | `Step 8: stop Metro ... done`, `... stop backend and drop database ... done`, `... stop LiveKit ... done`, prompt | that the phones were cleaned up and all is stopped |

## What surprised me
1. **Metro announces itself by mDNS on all interfaces** (UDP 5353, `dnssd-advertise`; `Bonjour.js` sends app name, slug, package names and the Expo account
   name if signed in). Metro's TCP port stays on loopback. This computer's WSL is in `nat` mode, so it should not reach the home network. By the source,
   `EXPO_UNSTABLE_BONJOUR=0` turns it off; I did not try that.
2. **A red screen leaves nothing on the computer.** `startMetroProcess` writes `data/phone-test-metro.log` only when Metro fails to start.
3. **One pairing for each run.** With a third account in the database the test screen stops with `More than one other phone was found` (I ran into it with my
   own script after the pairing script; the screen's sentence then says to stop and start the command).
4. After a crash nothing on the screen says anything, and the apps stay open; in a call that means the call and the microphone go on until `--stop`.
   (The call part of that is from the design, not tried: no phone.)
5. `pr-t039-s4-2e-body.md` says the command "tells you what to do with the cables". It says nothing about cables unless something fails.
6. The manifest gives a relative bundle address; the dev launcher of the installed version resolves it (read in its source). `package-lock.json` has no commit since 18 December.
7. The bundle holds the computer's project path (`EXPO_PUBLIC_PROJECT_ROOT`, usual for Expo in development); it goes to the phones only.

## Not rehearsed
Real `adb` and USB (usbipd); the APK actually running this bundle (native parts); install time and Android's questions; the microphone and speakers;
registration and pairing by the app itself (the pairing script and my call used the app's `ApiClient` from Node); `/health` through `toybox nc`, which a
phone without `curl` would take; a closed terminal window.

## My own files and slips
`bin/adb`, `run_command.py`, `fetch_bundle.py`, `fetch_assets.py`, `call_check.mts`, `list_dbs.mjs`, `selftest_adb.py`; logs in `logs/`, stand-in calls in `state/calls.log`.
The call check failed twice from my own script before it passed (the third account above; then the e2e helper's refusal of an IP address in a reply).
