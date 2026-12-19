# Yaarian threat model (short; draft 2026-12-18)

This lists the assets and trust boundaries that a BLOCKER finding must point at (see `docs/review-protocol.md`).
It summarises rules that already exist in `PROJECT.md`; when they differ, `PROJECT.md` wins and this file is
updated in the same PR.

## Assets

1. Users' private relationships: who is friends with whom, who enabled calls for whom, pending requests.
2. Call media: live audio in LiveKit rooms.
3. Identity data: account ids, session tokens, the 18+ declaration and age-assurance status.
4. Safety state: blocks, reports (including reports preserved for law enforcement), suspensions and bans.
5. Personal data that must never leave the device or server: email, phone, real name, IP, device and location data.

## Trust boundaries (a BLOCKER names one of these)

- **TB1 Session**: only a valid, unrevoked session token acts as its account; tokens never appear in URLs or logs
  (except the LiveKit room JWT exception in `PROJECT.md`).
- **TB2 Consent ladder**: no message before an accepted friend request; no call consent before warm-up; a call only
  with mutual, current consent; revoking consent is silent and immediate on the server.
- **TB3 Call admission**: a LiveKit token only when `roomTokenEligibility` passes; media access ends when a call is
  ended or blocked, within the accepted limitations recorded in `PROJECT.md`.
- **TB4 Block and safety**: a block removes friendship and consent, ends calls, and stops new requests; reports and
  their retention follow `PROJECT.md`.
- **TB5 Privacy**: no item from asset 5 in any client-visible payload, token, participant identity, display name,
  metadata or log line; strict contracts reject unknown keys.
- **TB6 No stranger pairing**: no endpoint, event or feature pairs non-friends, randomly or on demand.
- **TB7 Supply chain**: dependencies follow the "Dependencies" rules in `PROJECT.md`. Yaarian's `node_modules` files are hard links into one shared pnpm store, so modifying a file under `node_modules` changes it in every worktree (never do it).

## Accepted limitations (not BLOCKERs)

Only those written in `PROJECT.md` under "Accepted limitation", each with its human decision date. A reviewer that
finds behaviour inside an accepted limitation reports it as MINOR at most, and only if the code does not match the
limitation as written.

## Out of scope for M1

Device compromise, a malicious LiveKit operator, and network attackers able to break TLS.
