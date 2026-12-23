"""Scratch copies of the backend at ec2fb1fe (never the reviewed sources): head, m1, m2. My cases join the author's helpers."""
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

data = subprocess.run(["git", "archive", "ec2fb1fe", PREFIX], cwd=REPO, capture_output=True, check=True).stdout
for name in ("head", "m1", "m2"):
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

suite = (HERE / "head/src/attendance.test.ts").read_text()
helpers = suite[: suite.index('  it("S4c-1: an allowed join opens one row')]
extra = (HERE / "extra-cases.ts.txt").read_text()
(HERE / "head/src/zz-r3.test.ts").write_text('import { Client } from "pg";\n' + helpers + extra + "});\n")
print("ready")
