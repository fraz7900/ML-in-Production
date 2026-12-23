"""Scratch copies of the backend (never the reviewed sources): base (aa65f224) and head, m1, m2 (b2f60d12)."""
import io
import json
import subprocess
import tarfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
YAARIAN = REPO / "projects/yaarian"
PREFIX = "projects/yaarian/services/backend/"
FIRST_ROUND = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-041/s4b-opus-r1")

config = json.loads((YAARIAN / "tsconfig.base.json").read_text())
config["compilerOptions"] = {**config["compilerOptions"], "rootDir": "src", "outDir": "dist", "types": ["node"]}
config["include"] = ["src"]

for name, commit in (("base", "aa65f224"), ("head", "b2f60d12"), ("m1", "b2f60d12"), ("m2", "b2f60d12")):
    copy = HERE / name
    copy.mkdir(exist_ok=True)
    data = subprocess.run(["git", "archive", commit, PREFIX], cwd=REPO, capture_output=True, check=True).stdout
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

# My cases go into a copy of the author's suite, so that they use its helpers.
suite = (HERE / "head/src/rooms-kind.test.ts").read_text()
assert suite.endswith("});\n")
extra = (HERE / "extra-cases.ts.txt").read_text()
suite = suite[: -len("});\n")].replace(
    'import { newOpaqueId, type', 'import { appendFileSync } from "node:fs";\nimport { reconcileAcceptedCalls } from "./calls/routes.js";\nimport { lockPairKeys } from "./db.js";\nimport { newOpaqueId, type', 1)
(HERE / "head/src/zz-r2.test.ts").write_text(suite + extra + "});\n")

# The friend recording of the first round, with its log line, in both copies.
record = (FIRST_ROUND / "zz-friend-record.test.ts").read_text()
OLD = "redisPrefix: this.suite.redisPrefix, media: this.media, push });"
NEW = "redisPrefix: this.suite.redisPrefix, media: this.media, push, log: (line: string) => { (globalThis as any).zzLog?.push(line); } });"
for name in ("base", "head"):
    (HERE / name / "src/zz-friend-record.test.ts").write_text(record)
    harness = HERE / name / "src/pair-lock-harness.ts"
    text = harness.read_text()
    print(name, "harness line", text.count(OLD), "in recording", record.count(OLD))
    harness.write_text(text.replace(OLD, NEW))
print("ready")
