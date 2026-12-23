"""Scratch copies of the backend at 554886fd (never the reviewed sources): head, m1 and fix. My cases join the author's helpers."""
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

data = subprocess.run(["git", "archive", "554886fd", PREFIX], cwd=REPO, capture_output=True, check=True).stdout
for name in ("head", "m1", "m2", "fix"):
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
for name in ("head", "fix"):
    (HERE / name / "src/zz-r2.test.ts").write_text(helpers + extra + "});\n")


def swap(path: Path, pairs: list[tuple[str, str]]) -> None:
    text = path.read_text()
    for old, new in pairs:
        assert text.count(old) == 1, (path.name, old, text.count(old))
        text = text.replace(old, new)
    path.write_text(text)


# The smallest repairs I can think of.
# 1. No record when less than a second of the decision's own budget is left.
swap(HERE / "fix/src/rooms/join-check.ts", [
    ("async function decideUnderLock(db: PoolClient, deliver: Deliver, services: Services, row: InboxRow,\n  snapshot: Generation, room: RoomInfo | null)",
     "async function decideUnderLock(db: PoolClient, deliver: Deliver, services: Services, row: InboxRow,\n  snapshot: Generation, room: RoomInfo | null, deadline: number)"),
    ('if (call.kind === "practice" && !await openAttendance(db, {',
     'if (call.kind === "practice" && !(deadline - joinClock.now() >= 1_000 && await openAttendance(db, {'),
    ("participantSid: row.participant_sid })) services.warnAttendanceUnwritten?.();",
     "participantSid: row.participant_sid }))) services.warnAttendanceUnwritten?.();"),
    ("await decide(db, deliver, services, locked, snapshot, room);", "await decide(db, deliver, services, locked, snapshot, room, deadline);"),
])
# 2. The closing pass gets the same short limits as the leave.
swap(HERE / "fix/src/rooms/attendance.ts", [
    ("export async function closeUnknownAttendance(db: Db): Promise<void> {\n  await db.query(`UPDATE",
     "export async function closeUnknownAttendance(pool: Pool): Promise<void> {\n  await transact(pool, async (db) => {\n  await db.query(SET_LIMITS, RECORD_LIMITS);\n  await db.query(`UPDATE"),
    ("  [LEAVE_WAIT_SECONDS]);\n}", "  [LEAVE_WAIT_SECONDS]);\n  });\n}"),
    ("import { transact, type Db }", "import { transact }"),
])
print("ready")
