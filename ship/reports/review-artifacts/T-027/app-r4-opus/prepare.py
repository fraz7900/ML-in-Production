"""Reviewer O, round 4: builds four scratch copies of the app (head2, head1, old2, old1) with the review tests in them."""
from pathlib import Path
import shutil
import subprocess

SCRATCH = Path(__file__).resolve().parent
ROOT = SCRATCH.parents[1]
YAARIAN = ROOT / "projects/yaarian"
EVIDENCE = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027")
APP = "projects/yaarian/apps/mobile"
HEADS = {
    "head2": "45facc108faa353f3795fd7eeaa39da76d6babb9",
    "head1": "59219163a87faf9b95a10e84b1f5fd984403a7cf",
    "old2": "1ca328f4e15dcccc1d2dba654343b5a8a9acf87a",
    "old1": "ca78fb8064d4ef97387528213da1e51118d06c33",
}
REVIEW = [
    ("app-r3-opus/zzProbe3O.test.ts", "r3Opus.test.ts"),
    ("app-r3-astra/delta-second.test.ts", "r3Astra.test.ts"),
]
KEPT = ("src", "test-support", "__tests__", "package.json", "App.tsx", "app.json", "tsconfig.json")


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def link(place, target):
    if not place.exists():
        place.symlink_to(target, target_is_directory=True)


for name, commit in HEADS.items():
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
    for source, target in REVIEW:
        shutil.copyfile(EVIDENCE / source, app / "__tests__" / target)
    # My own probes: the harness of round 3 (everything before its first describe) and the cases of this round.
    harness = (EVIDENCE / "app-r3-opus/zzProbe3O.test.ts").read_text().split('describe("Q1 ')[0]
    (app / "__tests__/zzProbe4O.test.ts").write_text(harness + (SCRATCH / "cases.ts").read_text())
    print(name, commit, "ready")
