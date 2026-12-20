#!/usr/bin/env python3
"""T-028 slice 3 Opus second review: mutation run (s3-opus-). Run with -I from anywhere:
    python3 -I s3-opus-mutate.py <apps/mobile dir> <tmpdir> [ids...]
Each mutant replaces exactly one source string (asserted to occur once), runs the whole mobile jest suite with
--bail, records killed/survived, and restores the original bytes."""
import subprocess
import sys
from pathlib import Path

MOBILE = Path(sys.argv[1])
TMP = sys.argv[2]
ONLY = set(sys.argv[3:])

M = [
    # PR #89 (3a transport)
    ("89-offerFor-any-friendship", "src/api/client.ts", "CallConsentOffer.refine((offer) => offer.friendshipId === friendshipId)", "CallConsentOffer.refine(() => true)"),
    ("89-v2-socket-offers-v1", "src/events/eventSocket.ts", "return connect(options, EVENTS_SUBPROTOCOL_V2, parseServerFrameV2);", "return connect(options, EVENTS_SUBPROTOCOL, parseServerFrameV2);"),
    ("89-v2-parser-expects-v1", "src/events/serverEvents.ts", "parseFrame(ServerEventV2, SIGNALING_PROTOCOL_VERSION_V2, data)", "parseFrame(ServerEventV2, SIGNALING_PROTOCOL_VERSION, data)"),
    ("89-no-selected-protocol-check", "src/events/eventSocket.ts", "      if (current.protocol !== subprotocol) {\n", "      if (false) {\n"),
    ("89-confirm-path-v1", "src/api/endpoints.ts", "`/v2/friendships/${id}/call-consent/confirm`", "`/v1/friendships/${id}/call-consent/confirm`"),
    ("89-v1-sync-takes-v2-events", "src/viewmodel/consentSync.ts", "\"state\" in event && this.onEvent(event.state)", "this.onEvent((event as { state: never }).state ?? (event as { offer: never }).offer)"),
    ("89-no-receipt-expired-code", "src/api/errors.ts", "  \"receipt_expired\",\n", ""),
    # PR #95 (3b-i infrastructure)
    ("95-no-dedupe", "src/sync/confirmQueue.ts", "if (this.stopped || this.seen.includes(receipt)) return false;", "if (this.stopped) return false;"),
    ("95-late-callback-applies", "src/sync/confirmQueue.ts", "    if (this.active !== job) return;\n", "    if (this.active !== job && this.stopped) return;\n"),
    ("95-no-timeout", "src/sync/confirmQueue.ts", "const cancel = this.deps.later(() => this.settle(job, new ConfirmFailure(\"timeout\")), CONFIRM_TIMEOUT_MS);", "const cancel = () => undefined;"),
    ("95-discard-noop", "src/sync/confirmQueue.ts", "    if (this.queued.length === 0) return;\n    const reads", "    if (this.queued.length >= 0) return;\n    const reads"),
    ("95-stop-not-stopping", "src/sync/confirmQueue.ts", "    this.stopped = true;\n", ""),
    ("95-equal-offer-applies", "src/sync/revisionResource.ts", "this.revSpec.revision(state) <= this.revSpec.revision(this.confirmed)) return;", "this.revSpec.revision(state) < this.revSpec.revision(this.confirmed)) return;"),
    ("95-lower-reply-applies", "src/sync/revisionResource.ts", "if (reply !== null && (this.confirmed === null || this.revSpec.revision(reply) > this.revSpec.revision(this.confirmed))) {", "if (reply !== null) {"),
    ("95-old-read-clears-doubt", "src/sync/revisionResource.ts", "const verified = seq > this.doubtSeq;", "const verified = seq >= this.doubtSeq;"),
    ("95-enable-never-waits", "src/sync/revisionResource.ts", "    if (this.foreign === 0) return false;\n", "    return false;\n"),
    ("95-retire-despite-foreign", "src/sync/revisionResource.ts", "if (this.doubtSeq >= 0 || this.foreign > 0 || this.confirmed === null) return false;", "if (this.doubtSeq >= 0 || this.confirmed === null) return false;"),
    ("95-retire-ignores-doubt", "src/sync/revisionResource.ts", "if (this.doubtSeq >= 0 || this.foreign > 0 || this.confirmed === null) return false;", "if (this.foreign > 0 || this.confirmed === null) return false;"),
    ("95-detached-read-during-write", "src/sync/revisionResource.ts", " && !this.covered() && !waitsForWrite) void this.read(true);", " && !this.covered()) void this.read(true);"),
    ("95-lower-read-no-backoff", "src/sync/revisionResource.ts", "      this.backOff(); // a lower revision cannot verify anything: try again later\n      return;\n", "      return;\n"),
    ("95-superseded-unbounded", "src/sync/revisionResource.ts", "this.supersededRun < SUPERSEDED_LIMIT", "this.supersededRun < 1000"),
    ("95-checking-ignores-unresolved", "src/sync/revisionResource.ts", "checking: this.doubtSeq >= 0 || this.unresolved > 0", "checking: this.doubtSeq >= 0"),
    ("95-ambiguous-no-doubt", "src/sync/revisionResource.ts", "    this.doubtSeq = Math.max(this.doubtSeq, this.seq); // reads that started", "    void this.seq; // reads that started"),
    # PR #94 (3b-ii sync)
    ("94-turnoff-waits", "src/viewmodel/consentSyncV2.ts", "waitsForOffers: (_field, value) => value === true,", "waitsForOffers: () => true,"),
    ("94-apply-on-offer", "src/viewmodel/consentSyncV2.ts", "    const arrivedAt = this.resource.mark();\n", "    const arrivedAt = this.resource.mark();\n    this.resource.offer(confirmedFrom(offer, Number.MAX_SAFE_INTEGER - 1));\n"),
    ("94-detached-event-posts", "src/viewmodel/consentSyncV2.ts", "    if (kind === \"event\" && this.detached) {", "    if (kind === \"event\" && this.detached && false) {"),
    ("94-detached-read-posts", "src/viewmodel/consentSyncV2.ts", "      if (this.detached) throw new ConfirmFailure(\"detached\");", "      if (false) throw new ConfirmFailure(\"detached\");"),
    ("94-note-shown-while-checking", "src/viewmodel/consentSyncV2.ts", "view: checking ? { ...view, note: null, canCall: false } : view,", "view,"),
    ("94-no-retire-on-404", "src/viewmodel/consentSyncV2.ts", "if (failure instanceof ApiError && failure.status === NOT_FOUND) this.retire();", "void NOT_FOUND;"),
    ("94-finish-keeps-confirming", "src/viewmodel/consentSyncV2.ts", "    this.finishing = true;\n    this.queue.stop();\n", "    this.finishing = true;\n"),
    ("94-resync-noop", "src/viewmodel/consentSyncV2.ts", "    if (this.finishing || this.retired) return;\n    if (this.detached)", "    if (this.finishing || this.retired || true) return;\n    if (this.detached)"),
    ("94-no-superseded", "src/viewmodel/consentSyncV2.ts", "  failure instanceof ConfirmFailure &&\n", "  false &&\n"),
    ("94-failed-event-no-doubt", "src/viewmodel/consentSyncV2.ts", "      failed: () => this.resource.doubt(arrivedAt),", "      failed: () => undefined,"),
    ("94-read-no-discard", "src/viewmodel/consentSyncV2.ts", "    if (verifying) this.queue.discardQueued();", "    if (verifying && false) this.queue.discardQueued();"),
    ("94-wrong-friendship-event", "src/viewmodel/consentSyncV2.ts", "if (offer.friendshipId === this.friendshipId) this.enqueueOffer", "this.enqueueOffer"),
    ("94-app-stays-v1", "App.tsx", "{ consentProtocol: 2 }", "{ consentProtocol: 1 }"),
    ("94-app-reconnect-no-resync", "src/SignedInApp.tsx", "        wasClosed = false;\n        scope?.resync();\n", "        wasClosed = false;\n"),
    ("94-app-no-foreground-resync", "src/SignedInApp.tsx", "next === \"active\" && scope?.resync()", "next === \"active\" && undefined"),
    ("94-app-v2-uses-v1-socket", "src/SignedInApp.tsx", "    const closeSocket = connectEventsV2({", "    const closeSocket = (connectEvents as never as typeof connectEventsV2)({"),
    ("94-scope-default-v2", "src/sync/sessionScope.ts", "this.consentProtocol = consentProtocol ?? 1;", "this.consentProtocol = consentProtocol ?? 2;"),
    ("94-scope-resync-when-draining", "src/sync/sessionScope.ts", "  resync(): void {\n    if (this.phase !== \"open\") return;\n", "  resync(): void {\n"),
]


def run(mid: str, rel: str, old: str, new: str) -> str:
    path = MOBILE / rel
    original = path.read_bytes()
    text = original.decode()
    count = text.count(old)
    if count != 1:
        return f"BAD-PATTERN({count})"
    try:
        path.write_text(text.replace(old, new))
        proc = subprocess.run(
            ["npx", "jest", "--bail", "-w", "2", "--silent"],
            cwd=MOBILE, env={**__import__("os").environ, "TMPDIR": TMP}, capture_output=True, text=True, timeout=900,
        )
        out = proc.stdout + proc.stderr
        failing = [line.strip() for line in out.splitlines() if line.strip().startswith("FAIL ")]
        return ("KILLED " + "; ".join(failing[:2])) if proc.returncode != 0 else "SURVIVED"
    finally:
        path.write_bytes(original)


for mid, rel, old, new in M:
    if ONLY and mid not in ONLY:
        continue
    print(f"{mid}: {run(mid, rel, old, new)}", flush=True)
