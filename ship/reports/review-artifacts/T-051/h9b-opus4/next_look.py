"""Round 4 (Opus): after a TERM, does the next look get the lock at once? A helper deaf to TERM, a TERM to the look, and the next
look as soon as the first has ended (gap 0), when the helper is gone (as look.test.ts waits), or a little later.
Changed from the cut review's program: fewer looks for each job, the way of look.test.ts, the caller's errexit, one loaded core,
and who still lives of the first look's session at the moment it has ended.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/next_look.py [core]
"""
import concurrent.futures
import importlib.util
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("probe", HERE / "probe.py")
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)
LAST = subprocess.check_output(["git", "show", "83cf89fe1275099fa1170b3409681a69d4f6c54e:projects/yaarian/infra/server/look.sh"],
                               cwd=HERE.parents[1], text=True)
HEAD = probe.LOOK.read_text()
DEAF = '#!/bin/bash\ntrap "" TERM\necho $$ > DIR/pid\nexec sleep 60\n'
GOOD = '#!/bin/sh\nexec /usr/bin/date "$@"\n'
CORE = sys.argv[1:2] == ["core"]  # then the number of the core, 13 or 14
ROUNDS = 60 if CORE else 150


def gone(pid):
    """As `alive` of look.test.ts: a zombie counts as gone."""
    try:
        return ") Z " in Path(f"/proc/{pid}/stat").read_text()
    except OSError:
        return True


def rounds(job):
    n, which, text, gap, errexit = job
    w = probe.World(project=f"yaarian-set-rev10-o-p{n + (62 + 6 * (int(sys.argv[2]) - 13) if CORE else 50)}")
    script = w.dir / "look-copy.sh"
    script.write_text(text)
    env = {"PATH": f"{w.dir}:/usr/bin:/bin", "HOME": str(w.dir), **({"SHELLOPTS": "errexit"} if errexit else {})}
    tally, left = {}, 0
    for _ in range(ROUNDS):
        (w.dir / "pid").write_text("")
        w.tool("date", DEAF)
        child = w.start(look=script, env=env)
        helper = probe.wait_for(w.dir / "pid", 30)[0]
        # The helper runs now, so its file can be replaced for the next look: a new file, moved into place.
        w.tool("date.next", GOOD)
        (w.dir / "date.next").replace(w.dir / "date")
        child.send_signal(signal.SIGTERM)
        child.wait()
        if gap == "helper gone":
            while not gone(helper):
                time.sleep(0.025)
        else:
            time.sleep(gap)
        after = w.start(look=script)
        out, _ = after.communicate()
        left += bool(probe.session(child.pid)) if gap else 0
        child.communicate()
        bad = " ".join(line[:-7] for line in out.decode().splitlines() if line.endswith(" not ok"))
        key = f"exit {after.returncode}" + (f" ({bad})" if bad else "")
        tally[key] = tally.get(key, 0) + 1
    return (which + (", errexit" if errexit else ""), gap), tally, left


KINDS = [("this head", HEAD, 0, False), ("this head", HEAD, "helper gone", False), ("this head", HEAD, "helper gone", True),
         ("the last head", LAST, 0, False), ("the last head", LAST, "helper gone", False), ("this head", HEAD, 0.1, False)]
if sys.argv[3:] == ["heads"]:  # only the two heads, the next look at once
    KINDS = [("this head", HEAD, 0, False), ("the last head", LAST, 0, False)] * 3
JOBS = [(n, *kind) for n, kind in enumerate(KINDS * (1 if CORE else 2))]
if CORE:
    os.sched_setaffinity(0, {int(sys.argv[2])})
totals, lefts = {}, {}
with concurrent.futures.ThreadPoolExecutor(len(JOBS)) as pool:
    for kind, tally, left in pool.map(rounds, JOBS):
        lefts[kind] = lefts.get(kind, 0) + left
        for key, count in tally.items():
            totals.setdefault(kind, {})[key] = totals.get(kind, {}).get(key, 0) + count
for (which, gap), tally in totals.items():
    print(f"{'one core, ' if CORE else ''}{which}, next look after: {gap}: {tally}; first look's processes left later {lefts[(which, gap)]}", flush=True)
