"""F-T-051-849: a fresh copy of the tracked files, with no compiled shared package. Only adds files under this folder.
The npm dependencies are linked from the worktree, but @yaarian/* point into the copy itself."""
import io
import pathlib
import subprocess
import tarfile

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
COPY = HERE / "fresh"
MODULES = ROOT / "projects/yaarian/node_modules"

COPY.mkdir()
data = subprocess.run(["git", "archive", "HEAD", "projects/yaarian"], cwd=ROOT, capture_output=True, check=True).stdout
tarfile.open(fileobj=io.BytesIO(data)).extractall(COPY, filter="data")
app = COPY / "projects/yaarian"
target = app / "node_modules"
target.mkdir()
for entry in MODULES.iterdir():
    if entry.name == "@yaarian":
        (target / "@yaarian").mkdir()
        for workspace in entry.iterdir():
            (target / "@yaarian" / workspace.name).symlink_to(app / workspace.resolve().relative_to(ROOT / "projects/yaarian"))
    else:
        (target / entry.name).symlink_to(entry)
for nested in ROOT.glob("projects/yaarian/*/*/node_modules"):
    if nested.is_dir():
        (COPY / nested.relative_to(ROOT)).symlink_to(nested)
print("compiled shared in the copy:", (app / "packages/shared/dist").exists())
print(sorted((p.name, str(p.resolve().relative_to(COPY))) for p in (target / "@yaarian").iterdir()))
