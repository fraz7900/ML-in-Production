# T-019 round-2 Opus delta review: reproductions (design traces)

PR #22, delta `0dc2f5f..6f4df5e`, file `projects/yaarian/services/backend/docs/join-check.md` (302 lines at 6f4df5e).
Implementation base read: `origin/agent/T-016-yaarian-delivery-2` (e607d31; the doc cites 0be9a1b).
SDK sources: `projects/yaarian/node_modules` (livekit-server-sdk 2.20.2, @livekit/rtc-node 1.2.4, @livekit/protocol 1.56.0),
already installed in the review worktree. No experiment touched the shared stack. No tracked file was edited.

## S-201 (F-T-019-201, MAJOR): production config can run with no join check

Text at 6f4df5e:
- §1 line 17-18: "Disabled unless `LIVEKIT_WEBHOOK_ENABLED` is set; it is enabled only after the §2–§4 enforcement and
  §5 scoping tests pass." (new in the delta; `git show 0dc2f5f:...join-check.md | grep -c WEBHOOK_ENABLED` = 0)
- §5 line 171-172: config validation requires `LIVEKIT_ROOM_SCOPE=exclusive` in staging and production. Nothing
  requires `LIVEKIT_WEBHOOK_ENABLED` there, and §4.5 does not say whether the sweep is gated by the same flag.
- §5 line 172 cites "each environment has a dedicated LiveKit (§1)", but the delta removed that sentence from §1
  (round-1 line 18: "Use a dedicated LiveKit deployment per backend environment and database.").

Trace: implement §1 and §5 literally. Deploy with `DEPLOY_ENV=production`, `LIVEKIT_ROOM_SCOPE=exclusive`, flag unset
(the default). Config validation passes (only scope is checked). The listener is not mounted, LiveKit has no webhook
target or receives 404s, no `participant_joined` is checked. After a block, B's already-issued token (or a late room,
F-T-016-104) is admitted and stays until the T-016 cleanup pass at best; a rejoin into a recreated room is never removed.
PROJECT.md (D-004) "What the backend does: it checks every LiveKit join (participant-joined webhook) and removes ..."
is not met, and every test still passes because tests enable the flag.

Fix: config validation rejects staging/production unless the listener and the sweep are enabled (after T-019.1e lands),
and §1 restores the dedicated-LiveKit-per-environment requirement that `exclusive` relies on.

## S-203 (F-T-019-203, MINOR): a stale pre-lock probe can repair away a freshly settled generation

§2 step 2 (line 55) probes before locking; step 5 (line 71-72) starts the stale-room repair when "the present room
mismatches the retained generation with nothing pending"; §3 step 2 (line 96) `cleanRoom` deletes by name; at T-016
`media.close()` calls `DeleteRoom { room: callId }` with no SID check (rooms/media.ts close()).

1. Live call X has stale room R (SID S1, foreign metadata). B joins R; event E1 is verified.
2. E1 probes R: S1. E1 waits for the call lock (held by the stale-room repair's `cleanRoom`, which holds the call row
   across several RPCs).
3. Repair completes: absence confirmed, generation cleared, `room_retry_at` now. A's token request wins the lock next,
   reserves `repair`, sends CreateRoom (S2, N2); the next request settles S2/N2.
4. E1 gets the lock: retained generation S2/N2, nothing pending, probed room S1 -> "mismatch" -> inserts
   `room_cleanup` -> `cleanRoom` removes A and B and deletes R by name, which is now S2.
Result: the legitimate generation is destroyed and both parties are dropped. Fails closed (no safety rule broken),
bounded (one old event per spurious repair), but defeats F-T-019-101's "a live call cannot lock itself out" claim under
event backlog. Same issue for `room_started` (line 132-134): the doc does not say whether "mismatch" uses the event's
room SID or a fresh probe; now that stale events are processed (line 31-35), a backlogged `room_started` for S1 would
repair away S2 if the event SID is used.
Fix: under the lock, re-probe (or compare the probe against the generation read before probing and retry the check if
it changed); `room_started` decisions use a fresh probe, never the event SID; the repair's close deletes only when the
probed SID equals the stale SID it was started for.

## S-204 (F-T-019-204, MINOR): T2b has no named mechanism and relies on unverified native retry timing

§6 T2b (line 229-234): "cut B's transport; A blocks ... wait for ... confirmed cleanup ... stage the late room; B does a
full rejoin with the credentials its SDK holds". The doc never says how B's transport is cut for a native FFI client on
host-networked loopback, nor that it stays cut until the room is staged. If B's SDK reaches LiveKit while R is absent,
`auto_create=false` refuses it and the SDK may stop retrying; if the cut outlasts the Rust core's reconnect horizon
(not visible in node_modules: the core is a binary), no rejoin happens. Either way T2b ends inconclusive (line 259),
so nothing passes falsely, but "mandatory and deterministic" is not backed.
Installed SDK evidence: `@livekit/rtc-node` 1.2.4 `src/room.ts:446-453` `simulateScenario()` "deterministically force a
Resume ... or a full reconnect"; `SimulateScenarioKind.SIMULATE_FULL_RECONNECT` / `SIMULATE_SIGNAL_RECONNECT` used in
`src/tests/e2e.test.ts:904,914`; `tokenRefreshed` event and `room.token` (room.ts:169, 939-941) make the
"original or refreshed" record feasible.
Fix: name the fault injector (e.g. a test-only TCP/UDP relay for B) and the restore point (after staging), and add a
deterministic variant: B connected, block-path cleanup held, `simulateScenario(SIMULATE_FULL_RECONNECT)` -> a full
rejoin into the still-present room whose removal can only come from path `join`; use SIMULATE_SIGNAL_RECONNECT for T2c.

## S-202 (F-T-019-202, MINOR): slice T-019.1b spans two critical areas

§7 line 271 labels T-019.1b "calls". At T-016 head: `settleRoomProvisioning` and `prepareRoom` are in
`calls/routes.ts:121,158`, but `reserveProvisioning` (which must clear `room_nonce`/`room_sid`, §3 line 85) and
`Media.open`/`probe` (which must return the SID, line 84) are in `rooms/media.ts:78,124,63` (DeleteRoom by name at :101). 1b therefore edits
`calls/**` and `rooms/**`; review-protocol §1 allows one critical area per PR.

## S-205 (F-T-019-205, MINOR): LiveKit claims stated as fact

- §4.2 line 122-124: "Participant SIDs are unique across rooms" is server behaviour, not checkable in the SDK, and is not
  in the §8 unverified list (line 298-300). Completion of removal items depends on it.
- §6 T7 line 253-255: "with and without `nbf` on the token": `livekit-server-sdk` 2.20.2 `AccessToken.ts:209`
  always calls `.setNotBefore(new Date())`, so every minted token already has `nbf`; the "without" variant needs a
  hand-built JWT. Measurement only; does not affect the design.
