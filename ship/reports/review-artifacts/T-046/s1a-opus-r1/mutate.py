"""Take one guard out of a scratch copy at a time and run the author's tests on it. Writes only below data/s1a-opus-mut/."""

import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parents[1] / "s1a-opus-mut" / "base"
MUTANTS = [
    ("rules.py", '"--no-optional-locks", ', ""),
    ("rules.py", '"-c", "core.fsmonitor=false", ', ""),
    ("rules.py", ', "-c", "core.hooksPath=/dev/null"', ""),
    ("rules.py", ' if not name.startswith("GIT_")', ""),
    ("rules.py", '{"GIT_CONFIG_GLOBAL": "/dev/null", "GIT_CONFIG_NOSYSTEM": "1"}', "{}"),
    ("rules.py", 'line.split()[1:2] == [b"commit"]', 'line.split()[1:2] != [b"missing"]'),
    ("rules.py", "if commits - here or beyond(", "if beyond("),
    ("rules.py", '"refs/worktree", "refs/bisect"', '"refs/worktree"'),
    ("rules.py", '"--untracked-files=all"', '"--untracked-files=no"'),
    ("rules.py", "next(fields, None)", "pass"),
    ("rules.py", 'found.add("read_error", ["logs/HEAD"])', "pass"),
    ("rules.py", "if os.path.dirname(entry) != os.path.realpath(repo + \"/.git/worktrees\"):", "if False:"),
    ("rules.py", "if os.listxattr(item, follow_symlinks=False):", "if False:"),
    ("rules.py", "if rest:\n        raise ValueError", "if False:\n        raise ValueError"),
    ("rules.py", "GIT_TIMEOUT_SECONDS = 600", "GIT_TIMEOUT_SECONDS = None"),
    ("rules.py", "warnings.append(f\"processes of this user", "str(f\"processes of this user"),
    ("rules.py", 'found.add("task_mismatch")', 'found.add("task_mismatch" if branch != "x" else "idle")'),
    ("classify", "return code if code in known else common.STOPPED", "return code"),
    ("classify", '"--ro-bind", "/", "/"', '"--bind", "/", "/"'),
    ("collect", "COMMAND_TIMEOUT_SECONDS = 600", "COMMAND_TIMEOUT_SECONDS = None"),
    ("collect", "or sorted(container for container, _, _ in found) != sorted(ids)", ""),
    ("collect", "(os.path.normpath(path), os.path.realpath(path))", "(os.path.normpath(path),)"),
    ("collect", "if done.returncode:\n        raise", "if done.returncode > 1:\n        raise"),
    ("collect", "count >= PR_LIMIT", "count > PR_LIMIT"),
    ("collect", 'and pull["state"] in ("OPEN", "CLOSED", "MERGED")', ""),
    ("collect", "folder.mkdir()  #", "folder.mkdir(exist_ok=True)  #"),
]
for name, old, new in MUTANTS:
    file = HERE / name
    source = file.read_text()
    assert source.count(old) >= 1, (name, old)
    file.write_text(source.replace(old, new))
    try:
        done = subprocess.run(
            [sys.executable, "-m", "pytest", "-q", "-x", "-p", "no:cacheprovider", str(HERE)],
            capture_output=True, text=True, timeout=120,
        )
    finally:
        file.write_text(source)
    print("found   " if done.returncode == 1 else "SURVIVED" if not done.returncode else "ERROR   ", name, old[:70].replace("\n", " "))
