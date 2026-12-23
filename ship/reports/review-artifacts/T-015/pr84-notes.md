# T-015: what to keep from PR #84 (closed under D-266 / D-269)

PR #84, branch `agent/T-015-yaarian-calls-2a`, head `993a2a98` (branch kept). `main` has since replaced its controller, adapter and
design text. Three things from it are still missing on `main` and belong to T-015 (checked 2026-12-22 at main `0ee72694`):

1. **Mute.** #84: `CallController.mute(gen, muted)` passes the wish to the media layer only when `gen` is current and the phase is
   `active`. On `main`, `liveKitMedia.ts` has `setMuted`, but `CallController.ts` has no command that a screen can use.
2. **Speaker.** #84: `CallController.speaker(gen, enabled)`, with the same two conditions. On `main`, `liveKitMedia.ts` has `setSpeaker`
   and `audioQueue.ts` has the route `"default" | "speaker"`, but the controller has no command.
3. **Speaking.** #84: `CallMediaView = { connected, muted, speaker, speaking }` in the snapshot. On `main` the snapshot has
   `connected` only, so a screen cannot show who is speaking, or the current mute and speaker state.

Rules from #84's `docs/call-lifecycle.md` that go with them:
- Mute, route and speaking changes never change the call's lifecycle state.
- Mute and unmute run one after the other for the current room and act on the known track. Unmuting must never create a new track.
- A late mute, route or publication result from an earlier call never touches the current one. Test: call B wants the opposite of A's
  late result.
- `connected` means "audio is flowing". Show mute separately.

Tests worth copying: `apps/mobile/__tests__/callController.test.ts` on that branch, the mute, speaker and media-view cases.
