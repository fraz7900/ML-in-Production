"""Reviewer O, round 2: a scratch copy of the app at the repaired head, with the probes of both rounds in it."""
from pathlib import Path
import subprocess

SCRATCH = Path(__file__).resolve().parent
ROOT = SCRATCH.parents[1]
YAARIAN = ROOT / "projects/yaarian"
APP = "projects/yaarian/apps/mobile"
HEAD = "f9d7977b2d39313ae7398f57fe860ab2305460ab"
ROUND1 = ROOT / "data/app-small-points-review"
ASTRA = Path("/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-027/small-points-r1-astra")
KEPT = ("src", "test-support", "__tests__", "package.json", "App.tsx", "app.json", "tsconfig.json")


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def link(place: Path, target: Path) -> None:
    if not place.exists():
        place.symlink_to(target, target_is_directory=True)


app = SCRATCH / "head/apps/mobile"
app.mkdir(parents=True, exist_ok=True)
link(SCRATCH / "head/node_modules", YAARIAN / "node_modules")
link(app / "node_modules", YAARIAN / "apps/mobile/node_modules")
for path in git("ls-tree", "-r", "--name-only", HEAD, "--", APP).decode().splitlines():
    relative = Path(path).relative_to(APP)
    if relative.parts[0] in KEPT:
        target = app / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes(git("show", f"{HEAD}:{path}"))

unfriend = (app / "__tests__/unfriend.test.ts").read_text()
lines = (app / "__tests__/f9ProfileLines.test.ts").read_text()
harness = unfriend.split('describe("the question"')[0]
profile_harness = lines.split("test.each([false, true])(")[0]
assert harness != unfriend and profile_harness != lines
helpers = unfriend[unfriend.index("  // Round 2 of the review.\n"):unfriend.index('  it("368: a chat opened again starts as over')]
shared = (
    f"const HISTORY = `GET /v1/friendships/${{FRIENDSHIP}}/messages`;\nconst failed = () => jsonResponse({{ error: \"internal\" }}, 503);\n"
    "const ok = () => new Response(null, { status: 204 });\n"
)
probes = app / "__tests__"
(probes / "probeRound1.test.ts").write_text(harness + (ROUND1 / "appCases.ts").read_text())
(probes / "probeProfile.test.ts").write_text(profile_harness + (ROUND1 / "profileCases.ts").read_text())
(probes / "probeProfileAstra.test.ts").write_text(profile_harness + (ASTRA / "profile.ts").read_text())
(probes / "probeAstra.test.ts").write_text(harness + shared + 'describe("Astra", () => {\n' + helpers + (ASTRA / "chat.ts").read_text() + "});\n")
(probes / "probeDelta.test.ts").write_text(harness + shared + (SCRATCH / "deltaCases.ts").read_text())
print("ready", HEAD)
