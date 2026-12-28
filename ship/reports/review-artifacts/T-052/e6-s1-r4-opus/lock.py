"""T-052 S1 round 4 (Opus): a run killed while it holds the guard's lock, and a holder that does not let go.

Usage: DB=<name> python3 lock.py killed | held
Kills only the process group that it started itself.
"""
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

import lab

GUARD = lab.DB.replace("_test", "_guard_test")
PSQL = lab.scratch / "locks.mts"
TSX = str(lab.yaarian / "node_modules/.bin/tsx")


def vitest(backend, only):
    return subprocess.Popen(lab.command([lab.TEST, "-t", only]), cwd=backend, env=lab.environment(), stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, start_new_session=True)


def finish(tag, process, start):
    out = process.communicate()[0]
    (lab.scratch / f"lock-{tag}.log").write_text(out)
    print(f"-- {tag}: exit {process.returncode}, {time.time() - start:.1f} s", flush=True)
    lab.report(tag, out)


def main():
    backend = lab.make("a")
    if sys.argv[1] == "killed":
        watch = subprocess.Popen([TSX, str(PSQL), "until-held", GUARD], stdout=subprocess.PIPE, text=True)
        first = vitest(backend, "migration schema isolation")
        print(watch.stdout.readline().strip(), flush=True)
        os.killpg(first.pid, signal.SIGKILL)
        first.wait()
        killed = time.time()
        watch.communicate()
        print("killed; the server's sessions afterwards:", flush=True)
        subprocess.run([TSX, str(PSQL), "until-free", GUARD], check=False)
        finish("after-kill", vitest(backend, "keeps migrations inside|rejects a view|stops at a migration"), killed)
    else:
        holder = subprocess.Popen([TSX, str(PSQL), "hold", GUARD, "38"], stdout=subprocess.PIPE, text=True)
        print(holder.stdout.readline().strip(), flush=True)
        finish("held", vitest(backend, "keeps migrations inside|rejects a view|rejects extra schema|stops at a migration"), time.time())
        holder.wait()


if __name__ == "__main__":
    main()
