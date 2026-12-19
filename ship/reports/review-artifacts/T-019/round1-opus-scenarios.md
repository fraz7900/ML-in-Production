# T-019 PR #22 round 1, Opus second review: scenario traces (design review, head 0dc2f5f)

These are design-level traces. They use the T-016 fix head `origin/agent/T-016-yaarian-delivery-2` (0be9a1b) and
`livekit-server-sdk` 2.20.2 from the committed lockfile. No experiment was run against the shared LiveKit.

## S-101: an auto-created room locks out a live accepted call (F-T-019-101)

Assumption (not measured): LiveKit closes a room once it has been empty for its timeout (`emptyTimeout: 60` is set in
`rooms/media.ts:82`; the departure timeout is LiveKit's default), and with default `auto_create` a join to a missing
room creates it with empty metadata. The design itself relies on this (join-check.md:76-77, 196-197).

1. The call is accepted and provisioned with nonce N. join-check.md:74-75 keeps N on the call.
2. Both clients lose the network. The room empties and LiveKit closes it.
3. A's SDK rejoins with its refreshed token. LiveKit auto-creates room `<callId>` with metadata "" and a new SID.
4. `room_started`: the call is live and accepted, so the room is left alone (join-check.md:118-119).
5. `participant_joined`: metadata "" is not N, so A is removed (join-check.md:78-80, 89).
6. A requests a new token. In `rooms/routes.ts:55-66` the probe finds the room, nothing is pending and the room is
   present, so no repair runs and a token for the same impostor room is minted. Go to step 5.
7. The call cannot be joined until its deadline or until a human ends it. No part of the design deletes or reprovisions
   the room while the call is live.

Expected: a room without the call's generation proof is treated as absent. Delete it and repair, fenced against a
CreateRoom in flight, and the token route repairs when the nonce does not match.

## S-106: the shared local LiveKit sends every suite's events to one backend (F-T-019-106)

1. The §4 change applies to the single shared `infra/docker-compose.yml` LiveKit (also used by CI). It points
   `webhook.urls` at `http://127.0.0.1:3001/internal/livekit`.
2. Worktree X runs the T-019 backend on 3001 with its own test DB. Worktree Y (for example the T-011 e2e harness or the
   T-016 media tests) creates calls in its own DB and joins rooms on the same LiveKit.
3. X receives Y's `room_started` and `participant_joined`. The room name is not a call in X's DB, so it hits "missing
   or foreign mapping ... means remove" (join-check.md:67) and the orphan cleanup (join-check.md:131-135). X removes
   Y's participants and deletes Y's rooms.
4. Startup or maintenance inventory (join-check.md:140-143) does the same to every room on the instance.

join-check.md:134-135 says this "requires sole ownership" but names no mechanism that enforces it.

## S-107: fail-closed on a lock timeout removes a legitimate joiner (F-T-019-107)

1. The call is accepted. B is fetching its token. `rooms/routes.ts:29` holds `lockCall` (account and call rows) while
   `services.media.probe` runs (`rooms/routes.ts:55`, RPC timeout 2 s in `media.ts:16`).
2. A's `participant_joined` arrives. The join check runs `lockCall` on the same rows (join-check.md:69) with a bounded
   lock wait (join-check.md:49). If that wait is shorter than the probe, the check errors.
3. On "any check error ... attempt targeted removal" (join-check.md:49-51), A is removed although A is eligible.

The same thing happens while `cleanRoom` (`media.ts:165-187`) holds the call row across up to four 2 s RPCs. That case
only affects ended calls, so it is harmless there.
