"""Reviewer O, round 2: my cases behind the harness of unfriend.test.ts, and the round 1 reproductions beside them, unchanged."""
from pathlib import Path

SCRATCH = Path(__file__).resolve().parent
TESTS = SCRATCH.parents[1] / "projects/yaarian/apps/mobile/__tests__"
ROUND1 = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027")

source = (TESTS / "unfriend.test.ts").read_text()
harness = source.split('describe("the question"')[0]
assert harness != source
(TESTS / "zz-older-delta.test.ts").write_text(harness + (SCRATCH / "cases.ts").read_text())
for folder, name in [
    ("older-points-r1-opus", "zz-older-o"),
    ("older-points-r1-astra", "zz-older-send"),
    ("older-points-r1-astra", "zz-older-notice"),
    ("older-points-r1-astra", "zz-older-matrix"),
    ("older-points-r1-astra", "zz-older-overlap"),
    ("older-points-r1-astra", "zz-older-lists"),
]:
    (TESTS / f"{name}.test.ts").write_text((ROUND1 / folder / f"{name}.test.ts").read_text())
print("composed")
