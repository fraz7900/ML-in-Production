#!/usr/bin/env python3
"""T-028 slice 3 round-2 Opus delta review: tests-first check (s3-r2-opus-). Run with -I from anywhere:
    python3 -I s3-r2-opus-tests-first.py <repo worktree root> <tmpdir>
For each fix-pass test commit, puts the test file as of that commit over the source as of the commit before the fix,
runs that one jest file, and restores every byte. Expected: RED before the fix, GREEN with the fix."""
import os
import subprocess
import sys
from pathlib import Path

ROOT = Path(sys.argv[1])
TMP = sys.argv[2]
MOBILE = ROOT / "projects/yaarian/apps/mobile"
P = "projects/yaarian/apps/mobile/"

CASES = [
    # (label, {file: commit}, jest file, name filter)
    ("f596d79 releaseQueued tests over 7d26701 confirmQueue.ts (expect RED)",
     {"__tests__/confirmQueue.test.ts": "f596d79", "src/sync/confirmQueue.ts": "7d26701"}, "__tests__/confirmQueue.test.ts", None),
    ("f596d79 releaseQueued tests over b86db7f confirmQueue.ts (expect GREEN)",
     {"__tests__/confirmQueue.test.ts": "f596d79", "src/sync/confirmQueue.ts": "b86db7f"}, "__tests__/confirmQueue.test.ts", None),
    ("2caef78 P1 over 527334a consentSyncV2.ts (expect RED: P1 only)",
     {"__tests__/consentReceipts.test.ts": "2caef78", "src/viewmodel/consentSyncV2.ts": "527334a"}, "__tests__/consentReceipts.test.ts", "F-T-028-1701"),
    ("2caef78 P1 over 06d02ac consentSyncV2.ts (expect GREEN)",
     {"__tests__/consentReceipts.test.ts": "2caef78", "src/viewmodel/consentSyncV2.ts": "06d02ac"}, "__tests__/consentReceipts.test.ts", "F-T-028-1701"),
]


def show(commit: str, rel: str) -> bytes:
    return subprocess.run(["git", "show", f"{commit}:{P}{rel}"], cwd=ROOT, capture_output=True, check=True).stdout


for label, files, test, name in CASES:
    originals = {rel: (MOBILE / rel).read_bytes() for rel in files}
    try:
        for rel, commit in files.items():
            (MOBILE / rel).write_bytes(show(commit, rel))
        cmd = ["npx", "jest", "-w", "2", test] + (["-t", name] if name else [])
        proc = subprocess.run(cmd, cwd=MOBILE, env={**os.environ, "TMPDIR": TMP}, capture_output=True, text=True, timeout=600)
        out = proc.stdout + proc.stderr
        summary = [line.strip() for line in out.splitlines() if line.strip().startswith(("Tests:", "\u25cf "))]
        print(f"{label}: {'GREEN' if proc.returncode == 0 else 'RED'} | " + " | ".join(summary[:4]), flush=True)
    finally:
        for rel, data in originals.items():
            (MOBILE / rel).write_bytes(data)
