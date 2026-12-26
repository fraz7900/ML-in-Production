"""Run from a clean review root with shared built, local test services and a dedicated YAARIAN_TEST_DATABASE.
The caller owns creation and cleanup of this database. Each surviving mutation is a failure.
"""
from pathlib import Path
import os
import subprocess
import sys

database = os.environ["YAARIAN_TEST_DATABASE"]
assert database.startswith("yaarian_") and database.endswith("_test")
backend = Path("projects/yaarian/services/backend")
source = backend / "src"
clean = source / "auth/small-clean.ts"
app = source / "app.ts"
cases = {
    "twoOnly": (clean, "setInterval(trigger, SMALL_CLEAN_INTERVAL_MS)", "setTimeout(trigger, SMALL_CLEAN_INTERVAL_MS)"),
    "yieldOnce": (clean, "await inFlight;", "await Promise.resolve();"),
    "appNoWait": (app, "await smallClean?.close();", "void smallClean?.close();"),
}
survived = []
proof = Path("data/j3f-s/loaded-mutations.log")
proof.parent.mkdir(parents=True, exist_ok=True)
for case, (path, before, after) in cases.items():
    original = path.read_text()
    assert original.count(before) == 1
    marker = "LOADED-" + case + "-" + os.urandom(6).hex()
    try:
        path.write_text(original.replace(before, after) + '\nimport { appendFileSync } from "node:fs"; appendFileSync("../../../../data/j3f-s/loaded-mutations.log", "' + marker + '\\n");\n')
        run = subprocess.run(["../../node_modules/.bin/vitest", "run", "--maxWorkers=1", "--no-file-parallelism",
                              "--no-cache", "--no-fsModuleCache", "src/auth/small-clean.test.ts"],
                             cwd=backend, env={**os.environ, "YAARIAN_DB_TESTS":"1", "NODE_ENV":"test"},
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
        print(run.stdout)
        assert marker in proof.read_text()
        if run.returncode == 0:
            survived.append(case)
    finally:
        path.write_text(original)
if survived:
    sys.exit("Tests let these faults through: " + ", ".join(survived))
