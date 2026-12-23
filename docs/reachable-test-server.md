# A test server that real phones reach over Wi-Fi and mobile data

Plan, 2026-12-23, read at `8b8ba26e`. Nothing was installed, rented, registered or opened. Web pages were read on 2026-12-23.
**P** = read in code or on a dated page. **S** = suspected. `backend/` = `projects/yaarian/services/backend/src/`; `app/` = `projects/yaarian/apps/mobile/`; `lk/` = LiveKit v1.14.1 source. Basis: D-004, D-188, D-302, D-305, `t041-s4-rooms.md` 4.3, `t039-s4-harness.md` ("the harness").

## 0. In short
- **Recommendation:** first measure over USB with an artificial delay (section 6). Then rent one small server for one or two days, with everything on it, run it as `staging`, and destroy it.
- **The guard:** a proxy in front answers 404 to everybody who does not send a secret that only the two test phones have. Registration itself is not changed.
- **Cost:** about 1.30 USD a day plus tax. **Shipped code:** one optional property in the app, defaults unchanged. The rest is configuration and test scripts.

## 1. What must be reachable

| Part | Protocol, port | Through the proxy? | Needed for |
|---|---|---|---|
| Our API and event WebSocket | `https`/`wss`, TCP 443 | yes, `/v1/*` | sign-in, call, accept, token, events |
| LiveKit signalling | `wss`, TCP 443 | yes, `/rtc*` | **being listed** |
| LiveKit media | UDP 7882 (one port for all, `rtc.udp_port`); fallback TCP 7881 | no, direct | audio |
| Not reachable: webhook, Postgres, Redis, LiveKit's own port 7880 | loopback | never | |

- **Being listed needs only TCP 443 (P).** LiveKit stores a person right after the join, before the audio connection stands (`lk/pkg/service/roommanager.go:591, 622`). This settles the open point of 4.3: row 3 counts (32 s and 37 s), not row 4. But a person whose audio connection then fails drops out after about 15 s, so media must work too.
- The webhook `participant_joined` comes later, when the audio connection stands ([LiveKit events](https://docs.livekit.io/intro/basics/rooms-participants-tracks/webhooks-events.md)). It is not the measure for "listed".
- **Home routers and mobile networks** hide the phone behind address translation. That does no harm here: both phones call out to a server with a public address, and never each other.
- **TURN** (a relay for blocked networks) is not needed at first. LiveKit offers it for networks that block UDP and plain TCP ([deployment](https://docs.livekit.io/transport/self-hosting/deployment.md)). If a phone is listed but gets no audio on one network, that is a finding for the real servers, and TURN is a second step.
- **One suspect (S):** on IPv6-only mobile networks, Android's WebRTC has been reported not to find the way to an IPv4-only server ([thread](https://groups.google.com/g/discuss-webrtc/c/smt9ZMcCC4I)). Hence question 4.
- LiveKit clients ask Google's public STUN servers by default (`lk/config-sample.yaml:100-101`), so Google sees the phone's address. Acceptable for two test phones; a backlog item for real servers.

## 2. Options

| | A. LiveKit Cloud (free) + our backend elsewhere | B. Small rented server, everything on it | C. Tunnel from this computer | D. This computer, opened at the router |
|---|---|---|---|---|
| Strangers reach | Cloud's address; our proxy; one more public path for the webhook | the proxy (404), LiveKit's 401, two media ports | the proxy, and behind it the computer with all projects and keys | the same, and the home address becomes visible |
| Carries audio? | yes | yes | **no.** Cloudflare publishes web traffic only; other kinds need its program on the phone ([protocols](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/routing-to-tunnel/protocols/)). Tailscale Funnel: TLS only, relayed, limited bandwidth ([Funnel](https://tailscale.com/docs/features/tailscale-funnel)) | only if UDP gets through router, Windows and WSL (S) |
| Cost | 0 for LiveKit (5,000 participant minutes, hard cap, [quotas](https://docs.livekit.io/deploy/admin/quotas-and-limits.md)); the backend still needs B or C | about 1.30 USD a day | 0 | 0 |
| Accounts for the user | LiveKit, plus those of B or C | server provider; perhaps a domain | tunnel provider; perhaps a domain | perhaps a domain |
| User's set-up time (estimate) | 2 to 3 h | 1 to 2 h | 1 h, but not enough alone | half a day, may fail |
| True for later servers? | for Cloud: yes. For our own: phone and radio share only | for our own: yes, after correcting for distance. For Cloud: phone and radio share only | no: relay | no: home line, and a detour for phones on the same Wi-Fi |
| Verdict | possible; two outside parties, privacy review open (D-004 a) | **recommended** | C + A works, but exposes the agents' computer | no |

**Do numbers from one hold for the other?** Partly. This informs the choice between Cloud and our own server and does not make it.
- **Holds for both:** the app's share, sound start, radio wake-up, TLS, lost events. The pinned client (2.26.3) treats a Cloud address no differently in a normal connect: the region lookup is used only by its connection checks (P, searched).
- **Does not hold:** the time our backend needs to create and look up rooms (local here, over the internet with Cloud), the distance, Cloud's TURN (`*.turn.livekit.cloud`, [firewall page](https://docs.livekit.io/deploy/admin/firewall.md)), and the version, which Cloud chooses. Whichever is chosen later: repeat one block of 20 calls there before calls are switched on.

## 3. Safety
**The guard.** The proxy (Caddy) knows three rules; everything else is 404:
1. `/rtc*` goes to LiveKit. LiveKit refuses anybody without a room token, and only our backend makes those.
2. `/twirp/*` goes to LiveKit only from the server's own address. The backend needs it, because it has one LiveKit address for tokens and commands (`backend/config.ts:43`, `rooms/media.ts:64`).
3. `/v1/*` and `/health` go to our API only with the header `X-Test-Pass` and the right value (256 random bits).

- **Why this one:** without the pass nobody can register, so nobody can have a session. `POST /v1/accounts` is otherwise open to everyone; only a count limits it (`backend/auth/routes.ts:42-47`, `limits.ts:7`).
- **Not chosen:** a list of allowed addresses (mobile addresses change, and we would store them); client certificates (needs native app code); a VPN on the phones (hides exactly the network effects we want to measure); closing registration in the backend (a change in a critical path, not needed).
- **What a stranger sees:** the name appears in public certificate lists within minutes, so assume that scanners come. They get 404 everywhere, and 401 under `/rtc`, which tells them "LiveKit". The media ports answer only to a call that was already agreed. The name must therefore not contain "yaarian" or the user's name.
- **Provider firewall:** open are TCP 443, TCP 7881, UDP 7882, and SSH only from the user's own address. Port 80 stays closed: the certificate can be obtained over 443 (TLS-ALPN-01, [Let's Encrypt](https://letsencrypt.org/docs/challenge-types/)).

**Keys.** The set-up script makes them on the server: LiveKit key and secret, database password, cursor secret, pass. They stay in one file there that only root can read. The user runs it in their own terminal, and pastes only the pass into the measuring command, which keeps it in memory. **Agents never log in to the server, never run the measuring command in this mode and never see a key.** The SSH key gets a passphrase, because agents work under the same user on this computer.

**Logs.** Our backend logs neither address nor token (`backend/logging.ts:30-60`). Caddy and LiveKit could: Caddy's errors can contain the whole request with `access_token` (S), and LiveKit's log names addresses (S). So Caddy's default log goes to `discard` ([log option](https://caddyserver.com/docs/caddyfile/options)) and the LiveKit container gets no log at all. For a fault, the user switches them on briefly and deletes them.

**People.** Two adults who know about the test, invented handles, no other accounts, no recording. The harness's Start text stays.

**Switching off.** A timer on the server stops everything 12 hours after the start, if the user forgets. A stopped server still costs money; only destroying it ends the bill ([DigitalOcean](https://docs.digitalocean.com/products/droplets/details/pricing/)).
**Deleted by the user, on the same day:** the server with database and keys (no backup or snapshot is ever made), the DNS entry, the SSH key; the app on the phones. **Kept:** the table of numbers (section 5).

| Choice | Rule it touches | Result |
|---|---|---|
| Real host name with `wss://` | "LiveKit room-token exception", "Local-development LiveKit signaling" | kept as written; no loosening |
| Test pass in a header, never in an address | TB1 | kept |
| Webhook on, every join checked | D-004, TB3 | kept, and exercised with real phones for the first time |
| No log at proxy and LiveKit | Privacy rule, TB5 | kept |
| A new compose file that listens publicly | "`infra/docker-compose.yml`: local-only" | that file stays untouched; a new file needs one sentence in PROJECT.md (the human merges) |

## 4. What has to change, and as which environment it runs
**Backend: `staging`.** `development` would start silently with everything forgotten: database password, `devkey`, `secret`, cursor key, webhook off (`backend/config.ts:33, 42-45, 57, 62, 64`). `staging` refuses to start:

| Forgotten or wrong | Refused by (`backend/config.ts`) |
|---|---|
| `DATABASE_URL`, `REDIS_URL`, `LIVEKIT_API_KEY`, `DISCOVERY_CURSOR_SECRET` (32 characters), `CONSENT_ERA` missing | 33, 42, 44, 62, 64: no default |
| LiveKit address not `wss://` with a host name | 43, `packages/shared/src/calls.ts:149-168` |
| LiveKit secret missing or under 32 characters; so `secret` is refused | 45 |
| Webhook off, webhook port 0, or the same port as the API | 79-84, 74 |
| Room scope not `exclusive`; sweep on; consent version 3 on | 85-90, 97 |

- **An open webhook** cannot happen by configuration: it listens only on 127.0.0.1 (`backend/app.ts:50, 178`), as does the API (`:251`), and it checks LiveKit's signature. Only the proxy could expose it, and the proxy has no rule for it. Because of these fixed loopback addresses, all parts run with host networking on the one server.
- **The single missing check:** nobody notices that *LiveKit itself* still accepts `devkey` / `secret`. The backend's start does not ask LiveKit (`backend/app.ts:189-197, 211-212`), and LiveKit only logs an error for a short secret (`lk/pkg/config/config.go:951-955`). A LiveKit started with `--dev` would be open to everybody, while our backend starts. **Here** the set-up script checks it and stops everything: a token signed with the known pair must be refused.
  **For the real servers** the same question belongs in the backend's start outside development and test: its own small change with both reviews, not needed for this plan.
- Settings that `staging` accepts: `WARMUP_MIN_MESSAGES_EACH=1`, `CALL_RING_TIMEOUT_SECONDS=60`, `LIVEKIT_TOKEN_TTL_SECONDS=30` (harness, section 3), `CONSENT_ERA=1`.

**App: a development build with `EXPO_PUBLIC_API_URL=https://<name>`.** No change is needed for the address: development also accepts a real `https`/`wss` name (`app/src/config.ts:43-54`, `app/src/calls/liveKitSignaling.ts:49-53`). The harness exists only there (`__DEV__`), so a release build cannot measure.

**What has to be added to the harness slices:**

| Slice | Addition |
|---|---|
| S4.1 | One optional property `createSocket`, from `AppRoot` to `connectEvents` (`app/src/SignedInApp.tsx:84`; the option exists, `eventSocket.ts:24, 51`). With it and the existing `fetchImpl` (`App.tsx:17, 32`) the harness sends the pass on every request and on the event socket |
| S4.2 | Series mode: ends each call by itself 10 s after both are in, or at 60 s. A switch that drops `call.accepted` on the caller's phone. Times for "learned", "token", "join answer", "connected". **A person still taps Accept** |
| S4.3 | `--server <name>`: starts no LiveKit and no backend; `adb reverse` only for Metro (8081); asks for the pass; asks `/health` from the phone over the network under test |
| S4.4 | Transport is recorded, not judged: the PASS rule "`tcp`, port 17881" holds for USB only |
| New: S4.5 | `infra/reachable/`: compose file, `Caddyfile`, set-up, check and stop scripts; `scripts/listing-watch.ts`, which runs on the server (section 5) |

The code reaches the server as an archive that the user copies there. No GitHub login is stored on it. S4.5 needs both reviews, because it opens something to the internet.

## 5. The measurement
**Who measures what.** The watcher on the server asks LiveKit every 250 ms who is in the room and compares with `calls.accepted_at` (`migrations/004_call_media.sql:2`), so it uses one clock. Each phone measures durations with its own clock. "Join answer" on the phone and "listed" on the server are nearly the same moment, so the time to "learned" follows without comparing clocks.
**One line per call:** block, call number, role, event dropped or not, accept to listed for each person, the gap between them, the four phone times, transport, signal level, result. **Never:** address, handle, account or call id, cell id, phone model. The table lies in `data/` on this computer; only the summary goes into `ship/reports/`.
**The 30-second rule is off** during all of this, so that slow joins are seen and not cut off.

**Script for two people, A and B.** The phones stay on the USB cable for control. The rooms are apart, or the volume is low.
1. A starts the command. Both tap Start and allow the microphone. The command shows "2 accounts, friends, ready". If it sees a third account: stop, destroy the server.
2. For each block set the network, and wait until the command confirms it: **(1)** both Wi-Fi; **(2)** both mobile data, Wi-Fi off; **(3)** A Wi-Fi, B mobile; **(4)** both mobile with a weak signal, about -110 dBm or worse as the command reads it (cellar, or the phone in a metal tin).
3. In each block: A calls and B accepts 10 times, then B calls and A accepts 10 times. Then 10 more with the accept event dropped, 5 each way.
4. Network cut: during a call one phone goes into flight mode. 5 times on Wi-Fi, 5 on mobile data. The watcher notes how long LiveKit still lists it.
5. A stops the command, saves the table, and destroys the server.

**Duration (estimate):** 120 calls of about 45 s are 90 minutes, about 2.5 hours with changes and cuts. Two sittings are fine.

**From numbers to a yes or no.** A call counts as *healthy* if both people are listed in the end, however late.

| Result | Answer |
|---|---|
| Every gap at most 20 s after the correction below | **Yes**, 30 seconds can stay. The numbers go to the human anyway (D-305) |
| Any healthy gap above 20 s | **Decision for the human**, with the table: a longer time, or a shorter limit in the app |
| Any healthy gap of 30 s or more | **No**: the rule would have ended a healthy call |
| More than 1 of 20 calls in blocks 1 to 3 never connect | A network problem (TURN, IPv6), not a question of 30 seconds. Solve it first and repeat the block |

- **Correction for distance:** the script measures the round trip to the server. Add about 12 round trips (S, counted from the protocol steps) times the difference to the later server: 100 ms more are about 1.2 s.
- **What a yes is worth:** with no bad call in 20, the true rate can still be up to 14%; in 120, up to 2.5% (95% confidence). It is a good sign, not proof. After launch the server should count calls that end this way.

**Gap: practice calls with a closed app.** This cannot be measured now, because push and the screens do not exist. S6 must measure from the accept: push sent, push arrived, tapped, app started, signed in, call learned, listed. With the phone locked, the app closed, and the phone idle for an hour; on Wi-Fi and on mobile data; 20 calls each. The time a person takes to notice the push must be recorded separately. Until then a yes holds **for friend calls only**.

## 6. What can be measured sooner, without the internet
**Yes, the phone's own share, with the harness as planned.** Between `adb reverse` and backend/LiveKit goes a small program that delays the bytes (0, 100, 300 and 1,000 ms), limits the speed or holds everything for 5 s. It needs no `sudo`, no new package and no rule change: everything stays on loopback. 20 calls per setting.
- **Proves:** how long the app itself needs, how much each 100 ms of delay costs (this replaces the estimate of 12 round trips), and that the fallback after a lost accept event works. Because being listed does not need the audio connection (section 1), it works even if WebRTC does not get through the cable (harness, risk 1).
- **Does not prove:** radio wake-up, real loss, name lookup, TLS, UDP, address translation, IPv6. It cannot give a yes.
- **It can give an early no:** if gaps are above 20 s at 300 ms, the human gets the question without any server being rented.

## 7. Recommendation, steps and questions
**Option B, after the USB step.** Reference price: 2 shared processors, 4 GB memory and 40 GB disk cost about 0.053 USD an hour, 1.28 USD a day before tax (from the hourly prices on the DigitalOcean page above). Two days: below 3 USD.

| # | The user does | Undo |
|---|---|---|
| 1 | Nothing yet: agents build the harness and S4.5, both reviews pass, the USB step is measured | |
| 2 | Opens an account at the provider, with two-factor sign-in and a spending alert | close the account |
| 3 | Makes an SSH key with a passphrase and creates the server with the firewall of section 3; no backups | "Destroy" in the provider's panel |
| 4 | Points a neutral name at the server | delete the DNS entry |
| 5 | Copies the archive over and runs the set-up script; it makes the keys and starts everything | the stop script, or step 3's undo |
| 6 | Runs the check script. It must say: no pass 404, webhook 404, known LiveKit pair refused, other ports closed | if one fails, it stops everything by itself |
| 7 | Measures with the second person (section 5) | Ctrl-C stops at any time |
| 8 | Destroys the server, DNS entry and SSH key, removes the app from the phones, and says "gone" to the orchestrator, who logs it | |

**Questions only the user can answer**
1. May up to 5 USD be spent on a server for one or two days, with an account in your name? **Recommended: yes**, at DigitalOcean or a provider you already use.
2. Do you own a domain? **Recommended: a neutral subdomain of it.** Without one: a free name that contains the server's address, such as [nip.io](https://nip.io/). It passes our check, but a stranger runs that name service; acceptable for two days, never for real servers.
3. In which region will the later servers be? **Recommended: do not wait for that.** Take the region nearest to the two phones and correct for distance.
4. Which mobile networks do the two phones use, and do both have data? **Recommended: two different networks**, because they differ in address translation and IPv6.
5. Who is the second adult, for about 2.5 hours? **Recommended: somebody in the same home.** Alone it also works, but takes longer.

**Biggest risk:** the server is a public machine that somebody has to remember to destroy. The guard, the timer and step 8 limit that. The second: a yes covers two phones and two networks, not all users.

## 8. Not verified
- Nothing was run: not the proxy rules, not `staging` on a server, not a phone. The harness slices S4.1 to S4.5 do not exist on `main`.
- That Caddy passes the server's own requests by their address (rule 2); that React Native sends the extra header on the event socket on Android (the option is in its source); that the harness's `fetch` and the app's fetch guard work together.
- That LiveKit with `udp_port` and a fixed public address opens only the ports named here. The check script must show it.
- That Caddy's error log can hold the token, and which addresses LiveKit logs. The design assumes the worst for both.
- Prices without tax; not every DigitalOcean region offers the hourly prices used. Other providers' prices were not compared: Hetzner's official US price was not found.
- LiveKit Cloud: which version it runs, whether rooms can be kept from being created automatically, what it stores about phones, and in which regions the free plan works.
- The 45 s per call, the user's set-up times and the 12 round trips are estimates. The report about IPv6-only networks is old and may no longer hold.
