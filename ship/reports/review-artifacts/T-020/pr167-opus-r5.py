"""PR #167 round 5 reproductions (F-T-020-421 onwards). Fake docker only: no container is touched.

Run: python3 -B pr167-opus-r5.py PATH_TO/projects/yaarian
Runs the runbook's own commands, taken from its text, in the terminals the runbook names.
"""

import re
import subprocess
import sys
import tempfile
from pathlib import Path

root = Path(sys.argv[1]).resolve()
doc = (root / "apps/mobile/docs/two-phone-run.md").read_text()
start = next(b for b in re.findall(r"```bash\n(.*?)```", doc, re.S) if "up -d --no-deps livekit" in b)
row14 = next(x for x in doc.splitlines() if x.startswith("| 14 |"))
cmds = re.findall(r"`((?:mkdir|grep|docker) [^`]+)`", row14)
print("step 14 commands taken from the runbook:", *cmds, sep="\n  ")

FAKE = r"""
docker(){
  case "$*" in
    "ps -q --filter label=com.docker.compose.project=yaarian-two-phone") cat state ;;
    "ps -q --no-trunc "*) cat state ;;
    *" up -d --no-deps livekit")
      if [ -n "$BUSY" ]; then echo "port is already allocated" >&2; return 1; fi
      printf ownid > state ;;
    "logs "|"stop ") echo "invalid container name or ID: value is empty" >&2; return 1 ;;
    "logs ownid") printf '%s\n' "$LOG" ;;
    "stop ownid") : > state; echo "STOPPED ownid" ;;
    *) echo "UNEXPECTED $*" ;;
  esac
}
"""


def shell(cwd: Path, body: str, **env: str) -> str:
    p = subprocess.run(
        ["/bin/bash", "-c", FAKE + body],
        cwd=cwd,
        capture_output=True,
        text=True,
        timeout=10,
        env={"PATH": "/usr/bin:/bin", **env},
    )
    return (p.stdout + p.stderr).strip()


def fresh() -> Path:
    d = Path(tempfile.mkdtemp(dir=Path(__file__).parent))
    (d / "state").touch()
    return d


def running(d: Path) -> str:
    return (d / "state").read_text() or "none"


print("\n[A] normal run, step 14 in the SAME shell as step 2 (T1)")
d = fresh()
print(shell(d, start + "\n" + "\n".join(cmds), LOG="ok"), "| still running:", running(d))

print("\n[B] normal run, step 14 in another shell (T3, where A and B live)")
d = fresh()
print("T1:", shell(d, start))
print("T3:", shell(d, 'echo "LK_ID is [$LK_ID]"\n' + "\n".join(cmds)))
print("still running:", running(d), "| saved log:", (d / "data/two-phone-livekit.log").read_text().strip())

print("\n[C] step 2 repeated after it started the container")
d = fresh()
print(shell(d, start + "\n" + start + '\necho "LK_ID still set: $LK_ID"'), "| still running:", running(d))

print("\n[D] up fails on a busy port")
d = fresh()
print(shell(d, start, BUSY="1"))

print("\n[E] documented token check against sample lines (count of matching lines)")
grep = next(c for c in cmds if c.startswith("grep"))
samples = {
    "bare JWT": "Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln",
    "access_token URL": "GET /rtc?access_token=eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4In0.c2ln",
    "development key": "keys devkey: secret",
    "clean": "starting LiveKit server",
}
for name, line in samples.items():
    d = fresh()
    (d / "data").mkdir()
    (d / "data/two-phone-livekit.log").write_text(line + "\n")
    print(f"  {name}: {shell(d, grep)}")
