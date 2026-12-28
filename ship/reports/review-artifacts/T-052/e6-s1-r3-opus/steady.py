"""Is the unchanged guard steady beside other suites? The map test runs again and again in one lane while f6b-hold and other
database suites run in the other, all in one database, and churn.mts makes and drops schemas with tables at the same moment.
Usage: python3 steady.py seconds
"""
import os
import re
import subprocess
import sys
import time
from pathlib import Path

scratch = Path(__file__).resolve().parent
seconds = int(sys.argv[1])
env = {key: value for key, value in os.environ.items() if key not in ("DATABASE_URL", "REDIS_URL", "LANE")}
env = {**env, "YAARIAN_DB_TESTS": "1", "YAARIAN_TEST_DATABASE": "yaarian_t052s1r3o_test", "NO_COLOR": "1"}
OTHERS = ["src/safety/erase/f6b-hold.test.ts", "src/test-db.test.ts", "src/erase-migration.test.ts", "src/safety/erase/ended.test.ts"]


def vitest(lane, files):
    return subprocess.Popen(["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=1", *files],
                            cwd=scratch / lane / "projects/yaarian/services/backend", env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)


def result(out):
    return " / ".join(re.sub(r"\s+", " ", line).strip() for line in re.findall(r"^\s*(?:Tests|Duration)\s+.*$", out, re.M))


churn = subprocess.Popen(["projects/yaarian/node_modules/.bin/tsx", "data/t052-s1r3-o/churn.mts", str(seconds)], cwd=scratch.parents[1],
                         env={**env, "NODE_ENV": "test"}, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
end = time.time() + seconds
other = vitest("lane1", OTHERS)
guards, others = [], []
while time.time() < end:
    out = vitest("lane2", ["src/safety/erase/map.test.ts"]).communicate()[0]
    guards.append(result(out))
    print("guard", len(guards), guards[-1], "" if "failed" not in guards[-1] else out[-3000:], flush=True)
    if other.poll() is not None:
        text = other.communicate()[0]
        others.append(result(text))
        print("  others", others[-1], "" if "failed" not in others[-1] else text[-2500:], flush=True)
        other = vitest("lane1", OTHERS)
text = other.communicate()[0]
print("  others", result(text), "" if "failed" not in result(text) else text[-2500:])
print("churn:", churn.communicate()[0].strip())
print(f"guard runs {len(guards)}, red {sum('failed' in line for line in guards)}")
