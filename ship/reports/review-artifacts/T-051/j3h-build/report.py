import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile

worktree = Path(__file__).resolve().parents[2]
reports = worktree / "ship/reports"
reports.mkdir(exist_ok=True)
ledger = Path("/home/fraz79/projects/paseo-trial-repo/ship/status.json")
backend = "projects/yaarian/services/backend/src"
files = ("lock-sites.ts", "lock-sites.test.ts", "index-shutdown.test.ts", "stop-shutdown.test.ts", "upgrade.test.ts")

with tempfile.TemporaryDirectory(prefix="yaarian-j3h-report-") as root:
    ship = Path(root) / "ship"
    ship.mkdir()
    (ship / "status.json").symlink_to(ledger)
    (ship / "reports").symlink_to(reports, target_is_directory=True)
    subprocess.run(
        ["shipctl", "report", "T-051", "--status", "done", "--files", *(f"{backend}/{file}" for file in files),
         "--commands", "npm run typecheck", "npm run lint",
         "YAARIAN_TEST_DATABASE=yaarian_j3h_test npm test -- src/lock-sites src/index-shutdown src/stop-shutdown src/upgrade.test.ts src/auth/small-clean --maxWorkers=1 --reporter=verbose",
         "python3 data/j3h-faults/run.py old-order",
         "python3 data/j3h-faults/run.py failed-close-zero listen-late double-channel closed-socket-kept answer-never-begins fallback-five no-fallback healthy-close-slow",
         "git push origin agent/T-051-j3f-small-tests", "NODE_ENV=test node --import tsx ../../../../data/j3h-faults/drop.mts",
         "--metrics", "data/j3h-faults/final-tests.log", "--tests-tail", sys.argv[1]],
        cwd=worktree, env=dict(os.environ, SHIP_ROOT=root), check=True,
    )

path = reports / "T-051.json"
report = json.loads(path.read_text())
head = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=worktree, text=True).strip()
if report["status"] != "done" or report["head_commit"] != head:
    raise SystemExit("Report does not match the completed head")
print(path)
