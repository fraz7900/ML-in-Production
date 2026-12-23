"""F-T-020-421: failing test. Step 14 must stop this run's container in the terminal the runbook gives.

Run: YAARIAN_ROOT=PATH_TO/projects/yaarian python3 -B test_pr167_opus_r5.py
Fake docker only. Section B (and its LK_ID) is T1. Section A says "T3 for the commands you type", and step 14
starts with a command that needs T3's A and B. Unless step 14 names T1 for its docker commands, they run in T3.
"""

import os
import re
import subprocess
import tempfile
import unittest
from pathlib import Path

root = Path(os.environ["YAARIAN_ROOT"]).resolve()
doc = (root / "apps/mobile/docs/two-phone-run.md").read_text()
start = next(b for b in re.findall(r"```bash\n(.*?)```", doc, re.S) if "up -d --no-deps livekit" in b)
row14 = next(x for x in doc.splitlines() if x.startswith("| 14 |"))
docker_part = row14[row14.index("(T1); ") + len("(T1); ") :]
cmds = "\n".join(re.findall(r"`((?:mkdir|grep|docker) [^`]+)`", docker_part))
same_shell = re.search(r"\bT1\b", docker_part) is not None

FAKE = r"""
docker(){
  case "$*" in
    "ps -q "*) cat state ;;
    *" up -d --no-deps livekit") printf ownid > state ;;
    "logs ownid") echo "starting LiveKit server" ;;
    "stop ownid") : > state ;;
    *) echo "invalid container name or ID: value is empty" >&2; return 1 ;;
  esac
}
"""


def shell(cwd: str, body: str) -> str:
    p = subprocess.run(
        ["/bin/bash", "-c", FAKE + body], cwd=cwd, capture_output=True, text=True, timeout=10,
        env={"PATH": "/usr/bin:/bin"},
    )
    return p.stdout + p.stderr


class Step14(unittest.TestCase):
    def test_421_step_14_stops_the_container_and_the_next_run_can_start(self) -> None:
        with tempfile.TemporaryDirectory(dir=Path(__file__).parent) as d:
            (Path(d) / "state").touch()
            if same_shell:
                log = shell(d, start + "\n" + cmds)
            else:
                log = shell(d, start) + shell(d, cmds)
            left = (Path(d) / "state").read_text()
            next_run = shell(d, start)
        self.assertEqual(left, "", f"still running after step 14:\n{log}")
        self.assertNotIn("REFUSED", next_run)


if __name__ == "__main__":
    unittest.main()
