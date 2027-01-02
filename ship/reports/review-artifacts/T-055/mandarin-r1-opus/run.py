"""Reviewer O: run.py app|server. Named files only, one run after the other, at most two workers; prints a short result."""
from pathlib import Path
import os
import re
import subprocess
import sys

SCRATCH = Path(__file__).resolve().parent
MODULES = SCRATCH.parents[1] / "projects/yaarian/node_modules"
DATABASE = {
    "DATABASE_URL": "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian", "YAARIAN_DB_TESTS": "1",
    "DEPLOY_ENV": "test", "YAARIAN_TEST_DATABASE": "yaarian_mandarin_o_test",
}
KEEP = re.compile(r"^\s*[✕✓×]|^\s*(PASS|FAIL) |^\s*Tests?:?\s|^\s*Test (Suites|Files):?\s|Cannot find|SyntaxError|SEEN|AssertionError")


def run(title: str, command: list[str], folder: Path, extra: dict[str, str]) -> None:
    env = {key: value for key, value in os.environ.items() if key != "REDIS_URL"} | extra
    done = subprocess.run(command, cwd=folder, capture_output=True, text=True, timeout=400, env=env)
    out = re.sub(r"\x1b\[[0-9;]*m", "", done.stdout + done.stderr)
    print(f"== {title}: exit {done.returncode}")
    lines = [line for line in out.splitlines() if KEEP.search(line)]
    print("\n".join(lines if lines else out.splitlines()[-30:]))


def jest(copy: str, *names: str) -> None:
    files = [f"__tests__/{name}.test.ts" for name in names]
    run(f"app {copy}", ["node", str(MODULES / "jest/bin/jest.js"), "--maxWorkers=2", "--verbose", "--runTestsByPath", *files],
        SCRATCH / copy / "apps/mobile", {})


def vitest(copy: str, pattern: str | None, *files: str) -> None:
    only = [] if pattern is None else ["-t", pattern]
    run(f"server {copy}", ["node", str(MODULES / "vitest/vitest.mjs"), "run", "--maxWorkers", "2", "--reporter=verbose", *only, *files],
        SCRATCH / copy / "services/backend", DATABASE)


if sys.argv[1] == "app":
    jest("head", "probeNames")
    for made in ("base", "naive", "app"):
        jest(made, "lookPeople", "practiceTexts")
else:
    vitest("head", "zh|seeds 32|authenticates discovery", "src/backend.test.ts", "src/talk/probe-zh.test.ts")
    vitest("base", "offers Chinese", "src/backend.test.ts")
    vitest("head", None, "src/shown.test.ts", "src/app-body-limit.test.ts")
