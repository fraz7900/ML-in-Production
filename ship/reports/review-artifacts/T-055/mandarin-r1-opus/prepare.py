"""Reviewer O: scratch copies of app and server.

head:  the head, with the probes.
base:  the tests of the head against the three source files of the base.
naive: the head, but the whole name with its brackets goes into the pattern of LANGUAGE_WORD_MAP.
app:   the server of the head with the app's names of the base (step 1 of the brief alone).
"""
from pathlib import Path
import subprocess

SCRATCH = Path(__file__).resolve().parent
ROOT = SCRATCH.parents[1]
YAARIAN = ROOT / "projects/yaarian"
HEAD = "3be4fedc1a158d5201b948bc1ac49326297bb925"
BASE = "28ca1819d8e30b372a4bb7fd7beb86134a39e840"
NAMES = "apps/mobile/src/viewmodel/displayNames.ts"
PRACTICE = "apps/mobile/src/viewmodel/practiceTexts.ts"
CATALOG = "services/backend/src/catalog.ts"
CUT = '  .map((full) => full.split(" (")[0]!)\n'
OLDER = {"head": (), "base": (NAMES, PRACTICE, CATALOG), "naive": (), "app": (NAMES, PRACTICE)}


def git(*args: str) -> bytes:
    return subprocess.run(["git", *args], cwd=ROOT, check=True, capture_output=True).stdout


def shown(commit: str, path: str) -> str:
    return git("show", f"{commit}:projects/yaarian/{path}").decode()


def link(place: Path, target: Path) -> None:
    if not place.exists():
        place.symlink_to(target, target_is_directory=True)


assert git("rev-parse", "HEAD").decode().strip() == HEAD
assert git("status", "--porcelain").decode() == ""
tracked = [
    str(Path(path).relative_to("projects/yaarian"))
    for path in git("ls-files", "projects/yaarian/apps/mobile", "projects/yaarian/services/backend",
                    "projects/yaarian/tsconfig.base.json", "projects/yaarian/package.json").decode().splitlines()
]
talk = shown(HEAD, "services/backend/src/talk/routes.test.ts").split('  it("answers a held request')[0]
server = shown(HEAD, "services/backend/src/backend.test.ts")
mark = '  it("authenticates discovery cursors against'
assert server.count(mark) == 1

for name, older in OLDER.items():
    copy = SCRATCH / name
    for path in tracked:
        target = copy / path
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_bytes((YAARIAN / path).read_bytes())
    for path in older:
        (copy / path).write_text(shown(BASE, path))
    for place in ("node_modules", "apps/mobile/node_modules", "services/backend/node_modules"):
        link(copy / place, YAARIAN / place)

naive = SCRATCH / "naive" / NAMES
text = naive.read_text()
assert text.count(CUT) == 1
naive.write_text(text.replace(CUT, ""))

head = SCRATCH / "head"
(head / "apps/mobile/src/viewmodel/baseDisplayNames.ts").write_text(shown(BASE, NAMES))
(head / "apps/mobile/src/viewmodel/basePracticeTexts.ts").write_text(shown(BASE, PRACTICE))
(head / "apps/mobile/__tests__/probeNames.test.ts").write_text((SCRATCH / "appProbe.ts").read_text())
(head / "services/backend/src/backend.test.ts").write_text(server.replace(mark, (SCRATCH / "serverProbe.ts").read_text() + "\n" + mark))
(head / "services/backend/src/talk/probe-zh.test.ts").write_text(talk + (SCRATCH / "talkProbe.ts").read_text())
print("ready", ", ".join(OLDER))
