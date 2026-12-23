# T-039: `phone-test-livekit.sh` with the real Docker (2026-12-23, 13:55 to 13:58 EST, head b0c9cdb2)

Result: **steps 0 to 11 all as expected.** At the end LiveKit of the phone test is stopped and the ordinary containers are untouched.
T1, T2, T3 stand for the tokens. CID = `208e897aee37`, the one container of the project, before and after.

| Step | Seen | As expected |
|---|---|---|
| 0 state before | Compose v5.8.0; image v1.14.1 is there; ordinary postgres, redis, livekit run (healthy); one project container, CID, exited; no owner file; ports 17880 and 17881 free | yes |
| 1 `start T1` | Starting, Started, Waiting, Healthy, `OK: ...`; exit 0; 11.6 s; owner file `-rw-------` with T1 and the full id | yes |
| 2 `check` | `OK: ...`, exit 0 | yes |
| 3 `start T2` | `Already running (CID)`, exit 3; owner file still T1 and the same id | yes |
| 4 `stop T2` | `Nothing of this run is running; ... was not changed. By hand: ...`, exit 0; CID still up | yes |
| 5 `stop T1` | `Saved log`, `Stopped container CID...`, exit 0; none runs; same id, exited (0) | yes |
| 6 `start T2`, `stop T1`, `stop T2` | the same CID is used again; T1 leaves it; T2 stops it | yes |
| 7 by hand: `start`, `stop T2`, `stop`, `stop` | `OK`, the owner file is gone; T2 leaves it; stopped; `Nothing runs.` | yes |
| 8 Ctrl-C early (0.6 s after the start) and late (7.5 s), then at once `stop T3` | Compose ends at once and leaves the container running; the stop says `waiting for it to finish`, then stops it (1.2 s, 0.8 s); 15 s later none runs | yes, both |
| 9 `kill -9` on the script (1.5 s), then at once `stop T3` | Compose lives on and holds the lock until Healthy (11 s); the stop waits 10.5 s in all, then stops the container; 15 s later none runs | yes |
| 10 compare with 0 | ordinary containers: same ids, same start times, 0 restarts; project: same CID, exited; nothing removed | yes |
| 11 `npx tsx scripts/phone-call-test.ts --stop` | `No previous phone-test run to stop.`, exit 0 | yes |

## Remarks
- **F-T-039-1042 could not be seen.** There was only one container of the project, and making a second one was not allowed.
  The public source of exactly the installed version (v5.8.0, `pkg/compose/reconcile.go`, line 875: "Scale down: stop + remove excess
  containers") has the same rule as v5.0.0, so the finding stays open, from the source only. Compose left the one container alone in
  all six starts.
- After Ctrl-C the script with a token writes `Container CID did not become healthy`, although it was broken off. The tool does not
  show that line after Ctrl-C (review, case c8), so nobody sees it.
- In step 8 the signal went to the group of the script that I had started, as a terminal does it; in step 9 to its number only.

## Not tried
A removal (`docker rm`), an old or unhealthy container, two containers, an image that is missing, a restart of Docker, the whole tool
with phones. In steps 1 to 9 the script was called directly, not through `phone-call-test.ts`.

## Left behind
- Six LiveKit logs `projects/yaarian/data/phone-test-livekit-20261223T18*.log` (723 bytes each, owner only, git-ignored; no line matches a token).
- `/tmp/yaarian-phone-test-livekit.lock` (was there before) and `.lock.owner` (T3 of the last start; the next start replaces it).
- One command of mine was blocked by dcg before it ran (rule `core.filesystem:redirect-truncate-dynamic-path`, code 623658: a variable in
  a redirect). I wrote it again as plain commands with full paths; no allow-once.

## The helper of steps 8 and 9

```python
"""Steps 8 and 9 with the real Docker: break off `phone-test-livekit.sh start T3`, then `stop T3` at once.

Usage: python3 broken_off.py ctrl-c|kill <seconds after Compose says Waiting>
ctrl-c: SIGINT to the group of the script started here (as a terminal does). kill: SIGKILL to that script's number only.
"""
import os
import signal
import subprocess
import sys
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
YAARIAN = HERE.parents[1] / "projects" / "yaarian"
SCRIPT = ["bash", "scripts/phone-test-livekit.sh"]
TOKEN = (HERE / "tmp" / "t3.txt").read_text().strip()
PS = ["docker", "ps", "--filter", "label=com.docker.compose.project=yaarian-phone-test", "--format", "{{.ID}} {{.Status}}"]


def running() -> str:
    return subprocess.run(PS, capture_output=True, text=True, check=True).stdout.strip() or "none"


def main(how: str, seconds: float) -> None:
    began = time.monotonic()
    seen: list[str] = []
    waiting = threading.Event()
    start = subprocess.Popen([*SCRIPT, "start", TOKEN], cwd=YAARIAN, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, start_new_session=True)

    def read() -> None:
        for line in start.stdout:
            seen.append(f"{time.monotonic() - began:5.1f} s | {line.rstrip()}")
            if "Waiting" in line:
                waiting.set()

    reader = threading.Thread(target=read, daemon=True)
    reader.start()
    reached = waiting.wait(30)
    time.sleep(seconds)
    alive = start.poll() is None
    if alive and how == "ctrl-c":
        os.killpg(start.pid, signal.SIGINT)
    elif alive:
        os.kill(start.pid, signal.SIGKILL)
    print(f"{how} {time.monotonic() - began:.1f} s after the start; Waiting seen: {reached}; script still ran: {alive}")

    stop_began = time.monotonic()
    stop = subprocess.run([*SCRIPT, "stop", TOKEN], cwd=YAARIAN, capture_output=True, text=True, timeout=150, check=False)
    print(f"stop T3: exit {stop.returncode}, {time.monotonic() - stop_began:.1f} s\n{stop.stderr}{stop.stdout}".replace(TOKEN, "<T3>"))
    code = start.wait(30)
    reader.join(5)
    print(f"the start ended with {code} and had said:")
    print("\n".join(seen).replace(TOKEN, "<T3>"))
    print(f"right after: {running()}")
    time.sleep(15)
    print(f"15 s later: {running()}")


if __name__ == "__main__":
    main(sys.argv[1], float(sys.argv[2]))
```
