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
   (One exception, D-544: what a person writes about themselves in the bio; see "Privacy" in `PROJECT.md`.)

## Trust boundaries (a BLOCKER names one of these)

- **TB1 Session**: only a valid, unrevoked session token acts as its account; tokens never appear in URLs or logs
  (except the LiveKit room JWT exception in `PROJECT.md`).
- **TB2 Consent**: no message before an accepted friend request. Friend calls: no call consent before warm-up; a call
  only with mutual, current consent; revoking consent is silent and immediate on the server. Practice and open-to-talk
  calls (D-250): only after the chosen person accepts that one request, which is good for exactly one call. Threats: a
  forged or replayed acceptance, a pending request altered before it is accepted, a request used for another kind.
- **TB3 Call admission**: a LiveKit token only when `roomTokenEligibility` passes; media access ends when a call is
  ended or blocked, within the accepted limitations recorded in `PROJECT.md`.
- **TB4 Block and safety**: a block removes friendship and consent, ends calls, and stops new requests; reports and
  their retention follow `PROJECT.md`.
- **TB5 Privacy**: no item from asset 5 in any client-visible payload, token, participant identity, display name,
  metadata or log line; strict contracts reject unknown keys.
- **TB6 No random or automatic pairing**: no endpoint, event or feature picks a partner for anyone or connects people
  without the chosen person's acceptance. A live call between non-friends ends on a block, a suspension, switching the
  feature off, or its time limit, also after a server rollback: a server that does not know a call's kind ends the call.
- **TB7 Supply chain**: dependencies follow the "Dependencies" rules in `PROJECT.md`.

## Accepted limitations (not BLOCKERs)

Only those written in `PROJECT.md` under "Accepted limitation", each with its human decision date. A reviewer that
finds behaviour inside an accepted limitation reports it as MINOR at most, and only if the code does not match the
limitation as written.

## Out of scope for M1

Device compromise, a malicious LiveKit operator, and network attackers able to break TLS.
