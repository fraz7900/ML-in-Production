"""T-052 S1 round 4 (Opus): a second run inside the moment in which the COMMIT case has its schema saved.

Usage: DB=<name> python3 window.py   (three parts: lock as it is; lock taken out of the second run; the first run killed there)
"""
import os
import signal
import shutil
import subprocess
import time

import lab
from lock import GUARD, PSQL, TSX, finish, vitest

ROLLBACK = 'await db.query("ROLLBACK");\n      // Finds'
LOCK = 'await db.query("SELECT pg_advisory_lock(786195052)");'


def plant(backend, old, new):
    path = backend / lab.TEST
    text = path.read_text()
    assert text.count(old) == 1
    path.write_text(text.replace(old, new, 1))


slow, second = lab.make("c"), lab.make("b")
try:
    plant(slow, ROLLBACK, 'await db.query("ROLLBACK"); await db.query("SELECT pg_sleep(7)");\n      // Finds')
    for part in ("lock-in", "lock-out", "killed"):
        if part == "lock-out":
            plant(second, LOCK, "")
        if part == "killed":
            shutil.copy2(lab.source / lab.TEST, second / lab.TEST)
        first = vitest(slow, "stops at a migration that commits")
        subprocess.run([TSX, str(PSQL), "until-held", GUARD], check=False)
        start = time.time()
        if part == "killed":
            os.killpg(first.pid, signal.SIGKILL)
            first.wait()
        finish(f"window-{part}-second", vitest(second, "keeps migrations inside|rejects extra schema"), start)
        if part != "killed":
            finish(f"window-{part}-first", first, start)
finally:
    for backend in (slow, second):
        shutil.copy2(lab.source / lab.TEST, backend / lab.TEST)
