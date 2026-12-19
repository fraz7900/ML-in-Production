# Human decision log

Written only by the orchestrator. Entries are never edited or removed; corrections are new entries.
Format (PR #11, `PROJECT.md` "Human decisions"): date, who asked, the exact question and options as shown, the human's
answer verbatim, the channel, and what it changes. Earlier human decisions (2026-12-16 to 2026-12-18) are recorded
verbatim in `PROJECT.md` and in the task specs; they predate this log.

---

## D-001 (2026-12-18): Yaarian external-audit instructions (hold #7/#10, no timer settle, CI on T-016, native prototype)

- Asked by: the operator, after an external audit (GPT-6.3-Astra, xhigh) that the operator verified. Reply with
  verification marks: `/home/fraz79/reports/handoff_2026-12-18_yaarian-audit_REPLY_gpt-6.3-astra.md` (local).
- Question and options: none shown; the human approved four instructions.
- Channel: relayed by the operator in Paseo. The operator's message, quoted:

  > Human decision (2026-12-18, via operator; record it in ship/decisions.md as a D-NNN entry with this text). An
  > external audit (GPT-6.3-Astra, xhigh) was verified by the operator; the full reply with verification marks is at
  > /home/fraz79/reports/handoff_2026-12-18_yaarian-audit_REPLY_gpt-6.3-astra.md (read it). The human approved these
  > four instructions:
  >
  > 1. HOLD merges of PR #7 and PR #10 until the human decides a new media-termination limitation. Verified from
  > LiveKit's docs (Access tokens & grants): token expiry only governs the initial connection; the server
  > proactively issues refreshed tokens to connected clients; on self-hosted LiveKit, RemoveParticipant does not
  > invalidate the participant's existing token; token revocation is LiveKit Cloud only. Plus the T-016.2 reviewer
  > measured ~59 s of post-expiry admission on v1.14.1. The accepted limitation in PROJECT.md ("bounded by the token
  > TTL <= 60 s") rests on a wrong premise. Prepare ONE numbered human question with options (for example: LiveKit
  > Cloud with revocation; a self-hosted design that never re-creates a room name and gates admission another way;
  > accept a documented longer window for M1 with server-side enforcement on reconnect), each with what it costs and
  > what it guarantees for initial admission, reconnect and already-connected audio. Do not change PROJECT.md's
  > limitation text yourself.
  > 2. T-016 fix pass: provisioning/cleanup records must NOT be settled on a timer (`rooms/media.ts` 119-135 at
  > 7df1c84 settles at latest token exp + 5 s). Keep uncertain records until reconciled (explicit states, idempotent
  > operations, operator recovery). Update the fix-pass brief (PR #12) accordingly.
  > 3. CI gap: PR #10 targets `agent/T-009-yaarian-backend`, which predates `.github/workflows/yaarian.yml`, so the
  > Yaarian workflow has never run on the T-016 code (only the Python `check`). Make it run: merge current `main` into
  > the T-009 branch (and T-016 on top), or retarget PR #10 to `main` as a stacked PR. Do not accept T-016 until the
  > `yaarian` check passes on its head.
  > 4. M1 plan (tasks/M1-plan.md you are writing): add a minimal native two-device audio prototype (EAS or local
  > dev-client build; register -> friends -> consent -> call -> audio between two physical phones; microphone
  > permission, audio routing, interruption, end/block cleanup) BEFORE the call UI task T-015 is implemented, and
  > treat it as part of M1's exit. Also note the audit's other points as plan risks or backlog: sign-out persistence
  > (open T-010.6 MAJOR), delivery concurrency bounds, client sync coordinator (T-018), moderation and child-safety
  > operations, account deletion, privacy labels, and keeping "PR accepted" separate from "release ready" (critical
  > findings block release regardless of origin).
  >
  > Reply to the operator with: the D-NNN id, the PRs/branches you changed, and the numbered media question when
  > ready.

- What it changes:
  1. PR #7 (T-009) and PR #10 (T-016) are on merge HOLD until D-004 is answered. The orchestrator does not edit the
     PROJECT.md limitation text.
  2. T-016 fix pass 1 brief: no timer-based settlement; uncertain provisioning and cleanup records are kept until
     reconciled, with explicit states, idempotent operations and an operator recovery procedure. The earlier brief
     item "settle at exp + 60 s + 5 s" (PR #12) is withdrawn; the brief is updated in a tasks-only PR.
  3. PR #10 retargeted from `agent/T-009-yaarian-backend` to `main` as a stacked PR (2026-12-18 21:01 EST), so the
     `yaarian` workflow runs on its head. Merging `main` into the task branches was not used: it would delete 30
     tracked `ship/` files from each branch, and deletions need the human. T-016 is not accepted until `yaarian`
     passes on its head.
  4. `tasks/M1-plan.md`: a native two-device audio prototype before the T-015 call UI, part of M1's exit; the
     audit's other points as risks or backlog; "PR accepted" kept separate from "release ready".
  5. The orchestrator's earlier informal question about correcting the LiveKit window to TTL + ~60 s is withdrawn
     and replaced by D-004.

---

## D-002 (PENDING, asked 2026-12-18 20:46): seat for the T-016 fix pass after a provider stop

- Asked by: the orchestrator. Need by: 2026-12-19 morning.
- Question: The Sol implementer's T-016 fix pass 1 was stopped by its provider with "This content was flagged for
  possible cybersecurity risk". Nothing was pushed (PR #10 head 7df1c84); its uncommitted edits stay in the worktree
  unused. How should the fix pass continue?
  - (a) Recommended: move it to the free Claude implementer seat, starting fresh from 7df1c84 with the updated brief
    (D-001) and the design consultant's recommendation. The Astra reviewer and the Opus second reviewer still review
    it. The T-010 fix (D-003) then waits for a free Claude implementer.
  - (b) Retry once on the same Sol seat with the unchanged brief, in case it was a false positive.
  - (c) The human requests broader security access for the OpenAI account, then the Sol seat is relaunched.
  - (d) Something else.
- Answer: pending.

## D-003 (PENDING, asked 2026-12-18 20:27): one more narrow T-010 fix pass after review 6

- Asked by: the orchestrator. Need by: 2026-12-19 morning (critical path).
- Question: The narrowed T-010 PR #9 failed its Astra review at c9c652f (ship/reviews/T-010.6.json): 1 MAJOR
  (sign-out shows registration while an in-flight registration save can still persist the token; a restart during
  cleanup restores the account; also present on the baseline) and 2 MINORs (chat skips the storage-warning banner;
  the parked-module import test misses single-quoted, side-effect and dynamic imports). Earlier, "one narrow fix pass
  and one fresh Astra review" was allowed, and the narrowed pass already contained fixes. Allow one more narrow fix
  pass?
  - (a) Recommended: one more narrow fix pass for exactly these three findings plus a restart-during-sign-out test,
    then one fresh delta review; a FAIL goes to the human.
  - (b) Treat review 6 as final; the human decides PR #9's fate.
  - (c) Something else.
- Answer: pending.

## D-004 (PENDING, asked 2026-12-18): media-termination guarantee for Yaarian calls

- Asked by: the orchestrator, per D-001 instruction 1. Need by: 2026-12-20 (PR #7 and PR #10 stay on hold until then).
- Question: see the full text below. Options (a) to (d).
- Answer: pending.

### D-004 question text (as shown to the human)

On self-hosted LiveKit (the local stack and the current plan), a room token's expiry only controls the FIRST connection.
The server refreshes tokens for clients already connected, so they can reconnect after expiry. Removing a participant
does not invalidate their token. Only LiveKit Cloud can revoke tokens. LiveKit v1.14.1 also admitted a first connection
up to about 59 s after the signed expiry (reviewer measurement). So the PROJECT.md limitation "bounded by the token
TTL <= 60 s" is wrong, and PR #7 and PR #10 are on hold until you choose what Yaarian guarantees when a call ends or
someone is blocked.

In every option the blocking or hanging-up person's own app stops its microphone and leaves the room at once, so the
two people stop hearing each other even with no server help. The options differ in what the SERVER can enforce when a
client does not cooperate: a second device of the same account, a suspension by moderation, a crashed app on the
blocker's side, or a modified client.

Which guarantee should Yaarian have for M1?

- (a) LiveKit Cloud with token revocation for staging and production.
  - Costs: a paid third-party media service, and audio goes through LiveKit's cloud, which needs a privacy and
    data-processing review and store privacy-label updates. Needs an account and credentials (yours). The local M1
    stack stays self-hosted, so M1 tests cannot exercise revocation without a Cloud test project. About 1 PR in the
    backend rooms area. LiveKit documents limits on revocation that I have not yet read; they must be checked first.
  - First connection: a revoked token is refused once revocation applies, within LiveKit's documented limits.
  - Reconnect: refused for a revoked token.
  - Audio already connected: ended by room deletion or participant removal while LiveKit is reachable; no hard
    bound during a LiveKit Cloud outage.
- (b) Self-hosted, where a room name is used once and never created again, plus admission checked through LiveKit
  webhooks.
  - Costs: a design task (design consultant plus Astra designer), then about 2-3 backend PRs in the critical rooms
    area. Adds about 2-3 days to M1.
  - First connection: refused once the room is deleted, because rooms are never auto-created. If a delayed duplicate
    create brings the room back, the webhook handler deletes it within seconds while LiveKit is reachable.
  - Reconnect: refused once the room is gone.
  - Audio already connected: ended by room deletion within seconds while LiveKit is reachable; no hard bound during
    a LiveKit control-plane outage.
- (c) Recommended for M1: accept a documented longer window with server-side enforcement on every join and reconnect.
  - What it does: the backend receives LiveKit's participant-joined webhook, checks the call is still active,
    accepted and unblocked, and otherwise removes the participant and deletes the room. Uncertain cleanup records
    stay until reconciled (D-001).
  - Costs: about 1-2 backend PRs in the critical rooms area, plus a test that measures the three guarantees
    separately. Adds about 1-1.5 days. Before beta, the human decides again whether to move to (a), with measured
    numbers.
  - PROJECT.md (your PR) would say: an already-issued token can join or rejoin until the webhook check removes it
    (seconds while LiveKit is reachable). During a LiveKit outage there is no time bound; connected audio continues
    until LiveKit recovers or the client leaves.
  - First connection: removed within seconds of joining while LiveKit and the webhook are reachable.
  - Reconnect: same as first connection.
  - Audio already connected: ended by room deletion within seconds while LiveKit is reachable; no hard bound during
    an outage.
- (d) Defer: M1 has no deployment and no real users.
  - What it does: M1 documents best-effort cleanup only, and a media-termination decision becomes a release blocker
    before beta.
  - Costs: nothing now. PR #7 and PR #10 can merge after the T-016 fix pass passes review.
  - First connection, reconnect and audio already connected: no server guarantee in M1 beyond best-effort room
    deletion.

## D-005 (PENDING, asked 2026-12-18): remove seat and account names from older task specs

- Asked by: the orchestrator. Need by: 2026-12-20.
- Question: The repository is public. `tasks/T-009.md` to `tasks/T-018.md` name Paseo seat profiles. Should the
  orchestrator open a tasks-only PR replacing them with role names (no other change)?
  - (a) Recommended: yes, one tasks-only PR, merged by the orchestrator once the required checks pass.
  - (b) No, leave them.
- Answer: pending.

## D-006 (PENDING, asked 2026-12-18): build route, devices and network path for the native audio prototype (M1-P)

- Asked by: the orchestrator, per D-001 instruction 4. Need by: 2026-12-19.
- Question: M1 now includes a native two-device audio prototype (dev-client build on two physical phones:
  register -> friends -> consent -> call -> audio, with microphone permission, routing, interruption and end and
  block cleanup). It needs three things only the human can provide or approve. Which setup should M1-P use?
  - (a) Recommended: two Android phones over USB, built locally. A local Android dev-client build (needs the Android
    SDK and JDK installed on this machine: a system install the human approves or performs), and USB port forwarding
    so each phone reaches the local stack on its own loopback address. That keeps the PROJECT.md rule (`ws://` only
    on a loopback host in development) with no new infrastructure. The human or operator connects both phones and
    runs the session with a written checklist.
  - (b) EAS cloud builds (Android and/or iOS). Needs an Expo account and login (the human's), and for iPhones an
    Apple developer account and device registration. The phones then need `wss://` with a DNS name to reach the
    backend, which means a TLS tunnel or a small hosted test stack: new infrastructure, which needs its own approval.
  - (c) Something else (for example one Android and one iPhone, or a different network path).
- Answer: pending.
