#!/usr/bin/env python3
"""T-028 slice 3 round-2 Opus delta review: mutation run (s3-r2-opus-). Run with -I from anywhere:
    python3 -I s3-r2-opus-mutate.py <apps/mobile dir> <tmpdir> [ids...]
Each mutant applies one or more exact string replacements (each asserted to occur once), runs the whole mobile jest
suite with --bail, records killed/survived, and restores the original bytes. Run at 682c50f (#94 head, on #95 6e0d8ab)."""
import os
import subprocess
import sys
from pathlib import Path

MOBILE = Path(sys.argv[1])
TMP = sys.argv[2]
ONLY = set(sys.argv[3:])

Q = "src/sync/confirmQueue.ts"
V = "src/viewmodel/consentSyncV2.ts"
R = "src/sync/revisionResource.ts"
RELEASE_FILTER = 'const released = this.queued.filter((job) => job.kind !== "reply");'
KEEP_FILTER = 'this.queued = this.queued.filter((job) => job.kind === "reply");\n'
M = [
    # New code in the fix pass: ConfirmQueue.releaseQueued (#95) and its use in dispose (#94).
    ("r2-dispose-no-release", [(V, "    this.queue.releaseQueued(DETACHED);\n", "")]),
    ("r2-dispose-stop-instead", [(V, "    this.queue.releaseQueued(DETACHED);\n", "    this.queue.stop();\n")]),
    ("r2-dispose-cause-discarded", [(V, "    this.queue.releaseQueued(DETACHED);\n", "    this.queue.releaseQueued(DISCARDED);\n")]),
    ("r2-release-before-last-view", [(V, "    if (this.views > 0) return;\n    this.detached = true;\n",
                                      "    this.queue.releaseQueued(DETACHED);\n    if (this.views > 0) return;\n    this.detached = true;\n")]),
    ("r2-release-includes-replies", [(Q, RELEASE_FILTER, "const released = this.queued;"),
                                     (Q, KEEP_FILTER, "this.queued = [];\n")]),
    ("r2-release-only-events", [(Q, RELEASE_FILTER, 'const released = this.queued.filter((job) => job.kind === "event");'),
                                (Q, KEEP_FILTER, 'this.queued = this.queued.filter((job) => job.kind !== "event");\n')]),
    ("r2-release-not-removed", [(Q, KEEP_FILTER, "")]),
    ("r2-release-no-publish", [(Q, KEEP_FILTER + "    this.publish();\n", KEEP_FILTER)]),
    ("r2-release-no-fail", [(Q, "    for (const job of released) job.failed(new ConfirmFailure(cause));\n", "")]),
    ("r2-release-wrong-cause", [(Q, "    for (const job of released) job.failed(new ConfirmFailure(cause));\n",
                                 "    for (const job of released) job.failed(new ConfirmFailure(\"timeout\"));\n")]),
    ("r2-detached-not-superseded", [(V, "(failure.cause === DETACHED || failure.cause === DISCARDED ||", "(failure.cause === DISCARDED ||")]),
    # Round-1 survivors, re-run against the new tests (F-T-028-1702, -1703, -1704, -1705).
    ("95-lower-read-no-backoff", [(R, "      this.backOff(); // a lower revision cannot verify anything: try again later\n      return;\n", "      return;\n")]),
    ("94-finish-keeps-confirming", [(V, "    this.finishing = true;\n    this.queue.stop();\n", "    this.finishing = true;\n")]),
    ("94-no-superseded", [(V, "  failure instanceof ConfirmFailure &&\n", "  false &&\n")]),
    ("95-superseded-unbounded", [(R, "this.supersededRun < SUPERSEDED_LIMIT", "this.supersededRun < 1000")]),
    ("94-app-stays-v1", [("App.tsx", "{ consentProtocol: 2 }", "{ consentProtocol: 1 }")]),
    ("94-app-reconnect-no-resync", [("src/SignedInApp.tsx", "        wasClosed = false;\n        scope?.resync();\n", "        wasClosed = false;\n")]),
    ("94-app-no-foreground-resync", [("src/SignedInApp.tsx", "next === \"active\" && scope?.resync()", "next === \"active\" && undefined")]),
    ("94-app-v2-uses-v1-socket", [("src/SignedInApp.tsx", "    const closeSocket = connectEventsV2({",
                                   "    const closeSocket = (connectEvents as never as typeof connectEventsV2)({")]),
    ("94-scope-resync-when-draining", [("src/sync/sessionScope.ts", "  resync(): void {\n    if (this.phase !== \"open\") return;\n", "  resync(): void {\n")]),
]


def run(edits: list) -> str:
    originals = {}
    try:
        for rel, old, new in edits:
            path = MOBILE / rel
            if rel not in originals:
                originals[rel] = path.read_bytes()
            text = path.read_text()
            count = text.count(old)
            if count != 1:
                return f"BAD-PATTERN({rel}: {count})"
            path.write_text(text.replace(old, new))
        proc = subprocess.run(
            ["npx", "jest", "--bail", "-w", "2", "--silent"],
            cwd=MOBILE, env={**os.environ, "TMPDIR": TMP}, capture_output=True, text=True, timeout=900,
        )
        out = proc.stdout + proc.stderr
        failing = [line.strip() for line in out.splitlines() if line.strip().startswith("FAIL ")]
        return ("KILLED " + "; ".join(failing[:2])) if proc.returncode != 0 else "SURVIVED"
    finally:
        for rel, data in originals.items():
            (MOBILE / rel).write_bytes(data)


for mid, edits in M:
    if ONLY and mid not in ONLY:
        continue
    print(f"{mid}: {run(edits)}", flush=True)
