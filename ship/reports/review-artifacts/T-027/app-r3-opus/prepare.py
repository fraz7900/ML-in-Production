"""Reviewer O, round 3: builds four scratch copies of the app (head2, head1, old2, old1) with the review tests in them."""
from pathlib import Path
import shutil
import subprocess

SCRATCH = Path(__file__).resolve().parent
ROOT = SCRATCH.parents[1]
YAARIAN = ROOT / "projects/yaarian"
EVIDENCE = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027")
APP = "projects/yaarian/apps/mobile"
HEADS = {
    "head2": "1ca328f4e15dcccc1d2dba654343b5a8a9acf87a",
    "head1": "ca78fb8064d4ef97387528213da1e51118d06c33",
    "old2": "53306a527",
    "old1": "b29fe31a9",
}
REVIEW = [
    ("app-r2-astra/extra.test.ts", "r2AstraExtra.test.ts"),
    ("app-r2-astra/session.test.ts", "r2AstraSession.test.ts"),
    ("app-r2-astra/chatReview.test.ts", "r2AstraChat.test.ts"),
    ("app-r2-opus/zzProbe2O.test.ts", "r2Opus.test.ts"),
    ("app-r1-opus/zzProbeO.test.ts", "r1Opus.test.ts"),
    ("app-r1-astra/phoneReview.test.ts", "r1AstraPhone.test.ts"),
]


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


for name, commit in HEADS.items():
    app = SCRATCH / name / "apps/mobile"
    app.mkdir(parents=True, exist_ok=True)
    for link, target in [(SCRATCH / name / "node_modules", YAARIAN / "node_modules"), (app / "node_modules", YAARIAN / "apps/mobile/node_modules")]:
        if not link.exists():
            link.symlink_to(target, target_is_directory=True)
    for path in git("ls-tree", "-r", "--name-only", commit, "--", APP).decode().splitlines():
        relative = Path(path).relative_to(APP)
        if relative.parts[0] not in ("src", "test-support", "__tests__", "package.json", "App.tsx", "app.json", "tsconfig.json"):
            continue
        source = ROOT / path
        target = app / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        if name == "head2":
            shutil.copyfile(source, target)
        else:
            target.write_bytes(git("show", f"{commit}:{path}"))
    for source, target in REVIEW:
        shutil.copyfile(EVIDENCE / source, app / "__tests__" / target)
    probe = SCRATCH / "zzProbe3O.test.ts"
    if probe.exists():
        shutil.copyfile(probe, app / "__tests__/zzProbe3O.test.ts")
    print(name, commit, "ready")
