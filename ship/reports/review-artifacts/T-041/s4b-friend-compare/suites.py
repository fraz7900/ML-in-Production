"""The brief's "unchanged and green" suites and the rest of the backend, side by side with one worker each."""

import re
import subprocess
from pathlib import Path

HERE = Path(__file__).parent
ROOT = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend")
NAMED = re.compile(
    r"^(rooms-|join-|admission|webhook-|sweep|room-generation|stale-room|accept-marker|lock-sites\.|pr1[0-6]\d"
    r"|calls-|one-live-call|talk-schema|email-confirmed|account-created)"
)

files = sorted(str(path.relative_to(ROOT)) for path in (ROOT / "src").rglob("*.test.ts"))
groups = {
    "named": [file for file in files if NAMED.match(Path(file).name)],
    "rest": [file for file in files if not NAMED.match(Path(file).name)],
}
running = {
    name: subprocess.Popen(
        ["npx", "vitest", "run", *members, "--maxWorkers=1"],
        cwd=ROOT, stdout=(HERE / f"{name}.log").open("w"), stderr=subprocess.STDOUT,
    )
    for name, members in groups.items()
}
for name, process in running.items():
    code = process.wait()
    lines = (HERE / f"{name}.log").read_text().splitlines()
    summary = [line.strip() for line in lines if line.strip().startswith(("Test Files", "Tests ", "FAIL "))]
    print(f"{name}: {len(groups[name])} files, exit {code}")
    for line in summary[-30:]:
        print(f"    {line[:200]}")
