"""Reviewer O, round 5: scratch copies of the app at both heads, with and without the condition, with the review tests in them."""
from pathlib import Path
import shutil
import subprocess

SCRATCH = Path(__file__).resolve().parent
ROOT = SCRATCH.parents[1]
YAARIAN = ROOT / "projects/yaarian"
EVIDENCE = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027")
APP = "projects/yaarian/apps/mobile"
HEAD1 = "7e985235f1e1d68977fdc47a93952b7dccd0fece"
HEAD2 = "e8eac759eea2dab8a014b9cbd6bee8ec3ceb919a"
LINE = "if (canForgetFriend(key, friend, startedAt)) forgetFriend(key, friend);"
COPIES = {
    "head1": (HEAD1, None),
    "head2": (HEAD2, None),
    "head1_out": (HEAD1, "forgetFriend(key, friend);"),
    "head2_out": (HEAD2, "forgetFriend(key, friend);"),
    "head1_never": (HEAD1, ""),
    "head2_never": (HEAD2, ""),
}
REVIEW = [
    ("app-r4-astra/extra4.test.ts", "extra4.test.ts"),
    ("app-r3-astra/delta-second.test.ts", "r3Astra.test.ts"),
    ("app-r3-opus/zzProbe3O.test.ts", "r3Opus.test.ts"),
]
KEPT = ("src", "test-support", "__tests__", "package.json", "App.tsx", "app.json", "tsconfig.json")


def git(*args):
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def link(place, target):
    if not place.exists():
        place.symlink_to(target, target_is_directory=True)


for name, (commit, instead) in COPIES.items():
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
    harness = (EVIDENCE / "app-r4-astra/extra4.test.ts").read_text().split("it.each([")[0]
    (app / "__tests__/probe5O.test.ts").write_text(harness + (SCRATCH / "cases.ts").read_text())
    # W5 of round 4 (a friend again by the time the success comes), with the harness it was written for.
    harness4 = (EVIDENCE / "app-r3-opus/zzProbe3O.test.ts").read_text().split('describe("Q1 ')[0]
    (app / "__tests__/r4Opus.test.ts").write_text(harness4 + (EVIDENCE / "app-r4-opus/cases.ts").read_text())
    if commit == HEAD2:
        own = app / "__tests__/unfriendAskAgain.test.ts"
        extra = (SCRATCH / "askAgainCases.ts").read_text()
        text = own.read_text()
        assert text.endswith("});\n")
        (app / "__tests__/askAgain5O.test.ts").write_text(text[: -len("});\n")] + extra + "});\n")
    if instead is not None:
        file = app / "src/viewmodel/unfriend.ts"
        text = file.read_text()
        assert text.count(LINE) == 1
        file.write_text(text.replace(LINE, instead))
    print(name, commit, "ready")
