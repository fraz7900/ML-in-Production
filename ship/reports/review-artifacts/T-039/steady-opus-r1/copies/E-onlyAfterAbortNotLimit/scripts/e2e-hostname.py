"""Run test:e2e and check both complete output streams without exposing them."""

import os
import socket
import subprocess
from pathlib import Path

run = subprocess.run(
    ["npm", "run", "test:e2e"],
    cwd=Path(__file__).resolve().parent.parent,
    env=dict(os.environ, COMPOSE_PROFILES="media"),
    capture_output=True,
)
hostname = socket.gethostname().encode().lower()
if any(hostname in output.lower() for output in (run.stdout, run.stderr)):
    raise SystemExit("F-T-011-201: device hostname appeared in test:e2e output")
if run.returncode:
    raise SystemExit("test:e2e failed before the hostname check could pass")
print("PASS F-T-011-201: no device hostname in test:e2e stdout or stderr")
