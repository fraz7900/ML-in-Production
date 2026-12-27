from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import os
import re
import subprocess
import sys


artifacts = Path(__file__).resolve().parent
workspace = artifacts / "clean/projects/yaarian"
backend = workspace / "services/backend"
environment = {**os.environ, "DEPLOY_ENV": "test", "TMPDIR": str(artifacts / "tmp")}
environment.pop("YAARIAN_DB_TESTS", None)


def run(label, command, *, database="yaarian_j5b_a_test", cwd=backend, report_tests=False):
    with (artifacts / f"{label}.log").open("w") as output:
        result = subprocess.run(command, cwd=cwd, env={**environment, "YAARIAN_TEST_DATABASE": database},
                                stdout=output, stderr=subprocess.STDOUT)
    if report_tests:
        lines = (artifacts / f"{label}.log").read_text().splitlines()
        selected = [line.strip() for line in lines
                    if re.match(r"^\s*(Test Files\s|Tests\s|FAIL\s|×\s)", line)]
        print("\n".join(f"{label} {line}" for line in selected), flush=True)
        if not selected:
            print(f"{label} exit {result.returncode}", flush=True)
    return result.returncode


def shard(index):
    letter = "abcd"[index - 1]
    return run(f"shard-{letter}", ["npm", "test", "--", "--maxWorkers=1", "--fsModuleCache=false",
                                   f"--shard={index}/4", "--exclude=src/build.test.ts"],
               database=f"yaarian_j5b_{letter}_test", report_tests=True)


if sys.argv[1] == "suite":
    if (backend / "dist").exists():
        raise SystemExit("Clean server snapshot unexpectedly has dist")
    if run("build-shared", ["npm", "run", "build:shared"], cwd=workspace):
        raise SystemExit("Shared build failed. See build-shared.log")
    with ThreadPoolExecutor(max_workers=4) as workers:
        results = list(workers.map(shard, range(1, 5)))
    raise SystemExit(int(any(results)))
if sys.argv[1] == "build-test":
    raise SystemExit(run("build-test", ["npm", "test", "--", "--maxWorkers=1", "--fsModuleCache=false",
                                      "src/build.test.ts"], report_tests=True))
raise SystemExit("Unknown verification step")
