"""Reviewer O: scratch copies of the app at the head and at the base, with the probes of this review in both."""
from pathlib import Path
import subprocess

SCRATCH = Path(__file__).resolve().parent
ROOT = SCRATCH.parents[1]
YAARIAN = ROOT / "projects/yaarian"
APP = "projects/yaarian/apps/mobile"
COPIES = {
    "head": "3146d4fd8b3a78deaec2c6c269f1df87a9277046",
    "base": "6db4e3651b56a425ce9ea8e8fc09ce4f3eee63d3",
}
HEAD = COPIES["head"]
KEPT = ("src", "test-support", "__tests__", "package.json", "App.tsx", "app.json", "tsconfig.json")


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def link(place: Path, target: Path) -> None:
    if not place.exists():
        place.symlink_to(target, target_is_directory=True)


unfriend = git("show", f"{HEAD}:{APP}/__tests__/unfriend.test.ts").decode()
lines = git("show", f"{HEAD}:{APP}/__tests__/f9ProfileLines.test.ts").decode()
app_harness = unfriend.split('describe("the question"')[0]
profile_harness = lines.split("test.each([false, true])(")[0]
assert app_harness != unfriend and profile_harness != lines

for name, commit in COPIES.items():
    app = SCRATCH / name / "apps/mobile"
    app.mkdir(parents=True, exist_ok=True)
    link(SCRATCH / name / "node_modules", YAARIAN / "node_modules")
    link(app / "node_modules", YAARIAN / "apps/mobile/node_modules")
    for path in git("ls-tree", "-r", "--name-only", commit, "--", APP).decode().splitlines():
        relative = Path(path).relative_to(APP)
        if relative.parts[0] not in KEPT:
            continue
        target = app / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(git("show", f"{commit}:{path}"))
    # The tests of the head against the code of the base too: what was red before the repair.
    for test in ("unfriend", "unfriendAskAgain", "f9ProfileLines"):
        (app / f"__tests__/{test}.test.ts").write_bytes(git("show", f"{HEAD}:{APP}/__tests__/{test}.test.ts"))
    (app / "__tests__/probeApp.test.ts").write_text(app_harness + (SCRATCH / "appCases.ts").read_text())
    (app / "__tests__/probeProfile.test.ts").write_text(profile_harness + (SCRATCH / "profileCases.ts").read_text())
    (app / "__tests__/probeSpoken.test.ts").write_text(app_harness + (SCRATCH / "spokenCases.ts").read_text())
    print(name, commit, "ready")
