"""Planted faults, each in its own scratch copy of the backend, so no tracked file changes. Two copies at a time, one worker each.

Usage, under the lock, from the worktree root: python3 data/h9a-opus3/faults.py
"""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import re
from shutil import copy2, copytree, ignore_patterns
import subprocess

ROOT = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-opus")
BACKEND = ROOT / "projects/yaarian/services/backend"
HERE = ROOT / "data/h9a-opus3/copies"
WAITING = "src/staff/waiting.ts"
TEST = "src/staff/waiting-process.test.ts"
FULL_PIPE = "F-T-051-877: a full pipe"

# name: (file, old text, new text, only this test)
FAULTS = {
    "0-no-fault": (WAITING, "", "", None),
    "1-count-ignored": (WAITING, "return writeSync(1, line) === Buffer.byteLength(line);", "writeSync(1, line); return true;", None),
    "2-file-always-exit-0": (WAITING, "? process.exit(code) : notWritten();", "? process.exit(0) : notWritten();", None),
    "3-whole-file-line-is-2": (WAITING, "if (fstatSync(1).isFile()) return writtenWhole(`${text}\\n`) ? process.exit(code) : notWritten();",
                               "if (fstatSync(1).isFile()) { writtenWhole(`${text}\\n`); return notWritten(); }", None),
    "4-waits-for-the-goodbye": (WAITING, "await pool.end().catch(() => undefined);",
                                "await Promise.all([pool.end(), new Promise((r) => { pool.on(\"remove\", r); })]);", None),
    "5-no-limit-on-the-last-word": (WAITING, "  setTimeout(silent, LAST_WORD_LIMIT_MS);\n", "", None),
    "6-hard-limit-10.5-s": (WAITING, "HARD_LIMIT_MS = 8_000", "HARD_LIMIT_MS = 10_500", None),
    "7-round-2-test-form": (TEST, "stderr: pipe.writer, loader: NO_CHILD }", "stderr: pipe.writer }", FULL_PIPE),
    "8-look-always-fails-in-NO_CHILD": (TEST, 'name.replace(/js$/, "ts")', 'name.replace(/js$/, "missing")', FULL_PIPE),
}


def one(item: tuple[str, tuple[str, str, str, str | None]]) -> str:
    name, (file, old, new, only) = item
    copy = HERE / name
    copytree(BACKEND / "src", copy / "src", ignore=ignore_patterns("data"))
    copytree(BACKEND / "migrations", copy / "migrations")
    for plain in ("package.json", "vitest.config.ts"):
        copy2(BACKEND / plain, copy / plain)
    (copy / "node_modules").symlink_to(ROOT / "projects/yaarian/node_modules")
    text = (copy / file).read_text()
    if old:
        assert text.count(old) == 1, (name, text.count(old))
        (copy / file).write_text(text.replace(old, new))
    env = {**os.environ, "NO_COLOR": "1", "DEPLOY_ENV": "test", "YAARIAN_DB_TESTS": "1",
           "YAARIAN_TEST_DATABASE": "yaarian_t051h9a_o3_test",
           "DATABASE_URL": "postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian"}  # pragma: allowlist secret
    done = subprocess.run([str(ROOT / "projects/yaarian/node_modules/.bin/vitest"), "run", "--maxWorkers", "1",
                           "--reporter=verbose", TEST, *(["-t", only] if only else [])],
                          cwd=copy, env=env, capture_output=True, text=True, timeout=170)
    (HERE / f"{name}.log").write_text(done.stdout + done.stderr)
    lines = [line.strip()[:230] for line in done.stdout.splitlines()
             if re.match(r"^ +(×|✓)", line) or re.match(r"^ +Tests ", line)]
    red = [line for line in lines if not line.startswith("✓")]
    return f"{name}: exit={done.returncode}\n  " + "\n  ".join(red + [line for line in lines if "hard limit" in line and line.startswith("✓")])


HERE.mkdir(exist_ok=True)
with ThreadPoolExecutor(2) as pool:
    for result in pool.map(one, FAULTS.items()):
        print(result, flush=True)
