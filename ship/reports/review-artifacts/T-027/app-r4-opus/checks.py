"""Reviewer O, round 4: the last checks, in two lanes of one process each (one jest worker each), behind one lock.

Lane 1 works on the worktree as it is (reads only); lane 2 on the scratch copies.
"""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import re
import shutil
import subprocess
import time

SCRATCH = Path(__file__).resolve().parent
YAARIAN = SCRATCH.parents[1] / "projects/yaarian"
MOBILE = YAARIAN / "apps/mobile"
JEST = YAARIAN / "node_modules/jest/bin/jest.js"
SIGNED = "src/SignedInApp.tsx"
STORE = "src/viewmodel/unfriend.ts"
NEWER = "friendsAnsweredAt.current > (said?.asked ?? 0) &&"
RESTART = "if (overAt !== undefined) change(key, id, { overAt: 0 });"
SURVIVORS = [
    ("the same number is enough", SIGNED, NEWER, NEWER.replace("> (", ">= (")),
    ("the mark is dropped at a new start", STORE, RESTART, "if (overAt !== undefined) change(key, id, { overAt: undefined });"),
    ("only a settled mark starts again", STORE, RESTART, "if (overAt !== undefined && !removalsOf(key).get(id)?.running) change(key, id, { overAt: 0 });"),
]


def command(name: str, line: list[str], cwd: Path) -> str:
    start = time.monotonic()
    done = subprocess.run(line, cwd=cwd, capture_output=True, text=True, timeout=500)
    out = done.stdout + done.stderr
    kept = [one.strip() for one in out.splitlines() if re.search(r"^Tests:|^  ● |error|✖", one)][:14]
    return f"[{name}] exit {done.returncode}, {time.monotonic() - start:.0f} s " + " ;; ".join(dict.fromkeys(kept))


def jest(name: str, cwd: Path, *files: str) -> str:
    return command(name, ["node", str(JEST), "--runInBand", "--runTestsByPath", *[f"__tests__/{file}.test.ts" for file in files]], cwd)


def lane1() -> None:
    print(command("typecheck", ["npx", "--no-install", "tsc", "--noEmit", "-p", "apps/mobile/tsconfig.json"], YAARIAN), flush=True)
    changed = [f"apps/mobile/{one}" for one in (SIGNED, STORE, "src/screens/ChatScreen.tsx", "__tests__/unfriend.test.ts", "__tests__/unfriendAskAgain.test.ts")]
    print(command("lint of the changed files", ["npx", "--no-install", "eslint", *changed], YAARIAN), flush=True)
    print(jest("worktree: profile and slice files", MOBILE, "f5App", "f5bApp", "f5cApp", "openChatGone", "unfriend", "unfriendAskAgain"), flush=True)


def lane2() -> None:
    for new, old in (("head1", "old1"), ("head2", "old2")):
        tests = SCRATCH / new / "apps/mobile/__tests__"
        shutil.copyfile(SCRATCH / old / "apps/mobile/__tests__/unfriend.test.ts", tests / "unfriendBefore.test.ts")
        print(jest(f"{new}: unfriend.test.ts as it was before this pass", tests.parent, "unfriendBefore"), flush=True)
    app = SCRATCH / "head2/apps/mobile"
    for name, file, before, after in SURVIVORS:
        text = (app / file).read_text()
        assert text.count(before) == 1, name
        try:
            (app / file).write_text(text.replace(before, after))
            print(jest(f"fault, my probes: {name}", app, "zzProbe4O"), flush=True)
        finally:
            (app / file).write_text(text)


with ThreadPoolExecutor(max_workers=2) as lanes:
    for lane in [lanes.submit(lane1), lanes.submit(lane2)]:
        lane.result()
