"""Round 4 (Opus): after a TERM, does the next look get the lock at once? A helper deaf to TERM, a TERM to the look, and the next
look as soon as the first has ended (gap 0) or a little later. Says what the next look prints when it does not exit 0.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/next_look.py
"""
import concurrent.futures
import importlib.util
import signal
import subprocess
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
ROUNDS = 100


def rounds(job):
    n, which, text, gap = job
    w = probe.World(project=f"yaarian-set-rev10-o-p{n}")
    script = w.dir / "look-copy.sh"
    script.write_text(text)
    tally = {}
    for _ in range(ROUNDS):
        (w.dir / "pid").write_text("")
        w.tool("date", DEAF)
        child = w.start(look=script)
        probe.wait_for(w.dir / "pid")
        # The helper runs now, so its file can be replaced for the next look: a new file, moved into place.
        w.tool("date.next", GOOD)
        (w.dir / "date.next").replace(w.dir / "date")
        child.send_signal(signal.SIGTERM)
        child.communicate()
        time.sleep(gap)
        after = w.start(look=script)
        out, _ = after.communicate()
        bad = " ".join(line[:-7] for line in out.decode().splitlines() if line.endswith(" not ok"))
        key = f"exit {after.returncode}" + (f" ({bad})" if bad else "")
        tally[key] = tally.get(key, 0) + 1
    return which, gap, tally


JOBS = [(n, which, text, gap) for n, (which, text, gap) in enumerate(
    [("this head", HEAD, 0)] * 4 + [("the last head", LAST, 0)] * 4 + [("this head", HEAD, 0.02)] * 2 + [("this head", HEAD, 0.2)] * 2)]
totals = {}
with concurrent.futures.ThreadPoolExecutor(len(JOBS)) as pool:
    for which, gap, tally in pool.map(rounds, JOBS):
        for key, count in tally.items():
            totals.setdefault((which, gap), {})[key] = totals.get((which, gap), {}).get(key, 0) + count
for (which, gap), tally in totals.items():
    print(f"{which}, next look {gap} s after the end of the first: {tally}", flush=True)
