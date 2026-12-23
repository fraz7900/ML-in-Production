"""Scratch copies of the backend at de34b581 (never the reviewed sources): head, m1 and fix. My cases join the author's suite."""
import io
import json
import subprocess
import tarfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
YAARIAN = REPO / "projects/yaarian"
PREFIX = "projects/yaarian/services/backend/"

config = json.loads((YAARIAN / "tsconfig.base.json").read_text())
config["compilerOptions"] = {**config["compilerOptions"], "rootDir": "src", "outDir": "dist", "types": ["node"]}
config["include"] = ["src"]

data = subprocess.run(["git", "archive", "de34b581", PREFIX], cwd=REPO, capture_output=True, check=True).stdout
for name in ("head", "m1", "fix"):
    copy = HERE / name
    copy.mkdir(exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(data)) as archive:
        for member in archive.getmembers():
            if member.isfile():
                target = copy / member.name.removeprefix(PREFIX)
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(archive.extractfile(member).read())
    (copy / "tsconfig.json").write_text(json.dumps(config, indent=1))
    link = copy / "node_modules"
    if not link.is_symlink():
        link.symlink_to(YAARIAN / "node_modules")

# Only the author's helpers, then my cases.
suite = (HERE / "head/src/attendance.test.ts").read_text()
helpers = suite[: suite.index('  it("S4c-1: an allowed join opens one row')]
extra = (HERE / "extra-cases.ts.txt").read_text()
for name in ("head", "fix"):
    (HERE / name / "src/zz-r1.test.ts").write_text(helpers + extra + "});\n")

# The smallest repair I can think of, to see that the case is about this one wait: a short lock wait inside the savepoint.
target = HERE / "fix/src/rooms/attendance.ts"
text = target.read_text()
OLD = "  try {\n    await db.query(`INSERT INTO call_attendance"
assert text.count(OLD) == 1
target.write_text(text.replace(OLD, "  try {\n    await db.query(\"SET LOCAL lock_timeout = 250\");\n    await db.query(`INSERT INTO call_attendance"))
print("ready")
