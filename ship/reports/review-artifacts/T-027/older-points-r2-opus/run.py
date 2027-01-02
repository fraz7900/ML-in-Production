"""Reviewer O: runs named test files under the lock and prints a short result: run.py FILE... [-t NAME]"""
from pathlib import Path
import re
import subprocess
import sys

YAARIAN = Path(__file__).resolve().parents[2] / "projects/yaarian"
JEST = YAARIAN / "node_modules/jest/bin/jest.js"


def jest(names: list[str], only: str | None = None) -> tuple[int, str]:
    files = [f"__tests__/{name}.test.ts" for name in names]
    extra = [] if only is None else ["-t", only]
    done = subprocess.run(
        ["flock", "-w", "7000", "/tmp/yaarian-tests-a.lock", "node", str(JEST), "--maxWorkers=2", "--verbose", *extra, "--runTestsByPath", *files],
        cwd=YAARIAN / "apps/mobile", capture_output=True, text=True,
    )
    return done.returncode, done.stdout + done.stderr


if __name__ == "__main__":
    args = sys.argv[1:]
    only = args[args.index("-t") + 1] if "-t" in args else None
    names = args[: args.index("-t")] if "-t" in args else args
    code, out = jest(names, only)
    for text in out.splitlines():
        if re.search(r"^\s*✕|^\s*(PASS|FAIL) |^Tests:|^Test Suites:|Cannot find|SyntaxError|SEEN", text):
            print(text[:4000])
    for block in re.split(r"\n(?=  ● )", out)[1:]:
        if "onsole" not in block[:40]:
            print("\n".join(line[:300] for line in block.splitlines()[:24]))
            print("-----")
    print("exit", code)
