"""One planted fault at a time in a scratch copy. Usage: python3 -I mutants.py m1|m2 (each copy runs its own half)."""
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
COPY = HERE / sys.argv[1]
A, J, W, APP = "src/rooms/attendance.ts", "src/rooms/join-check.ts", "src/rooms/webhook.ts", "src/app.ts"
ATT, KIND = "src/attendance.test.ts", "src/rooms-kind.test.ts"
LEAVE = "  await transact(pool, async (db) => {\n    await db.query(SET_LIMITS, RECORD_LIMITS);\n"

FAULTS: list[tuple[str, str, str, str, str]] = [
    ("record without its own limits", ATT, A, "  try {\n    await db.query(SET_LIMITS, RECORD_LIMITS);\n", "  try {\n"),
    ("no lock limit (statement limit only)", ATT, A, "[String(RECORD_LOCK_TIMEOUT_MS), String(RECORD_STATEMENT_TIMEOUT_MS)]", '["0", String(RECORD_STATEMENT_TIMEOUT_MS)]'),
    ("no statement limit (lock limit only)", ATT, A, "[String(RECORD_LOCK_TIMEOUT_MS), String(RECORD_STATEMENT_TIMEOUT_MS)]", '[String(RECORD_LOCK_TIMEOUT_MS), "0"]'),
    ("limits not put back after a written row", ATT, A, "    await db.query(SET_LIMITS, [before.lock, before.statement]);\n", ""),
    ("limits set before the savepoint", ATT, A, '  await db.query("SAVEPOINT attendance");\n  try {\n    await db.query(SET_LIMITS, RECORD_LIMITS);\n',
     '  await db.query(SET_LIMITS, RECORD_LIMITS);\n  await db.query("SAVEPOINT attendance");\n  try {\n'),
    ("leave without limits", ATT, A, LEAVE, "  await transact(pool, async (db) => {\n"),
    ("closing pass only after success", ATT, APP, '.catch(() => logging.logger.error("maintenance"))\n          // Last, and also after an earlier step that failed (F-T-041-905).\n          .then(', ".then("),
    ("memory keyed by the room only", KIND, J, "JSON.stringify([roomSid, participantSid])", "JSON.stringify([roomSid])"),
    ("memory without a limit where it is used", KIND, J, "participantSid]), MAX_LOGGED_REFUSALS", "participantSid]), Infinity"),
    ("no savepoint", ATT, A, '    await db.query("ROLLBACK TO SAVEPOINT attendance");\n    return false;', "    return false;"),
]

for name, test, file, old, new in FAULTS[int(sys.argv[1] == "m2")::2]:
    path = COPY / file
    before = path.read_text()
    assert before.count(old) == 1, (name, before.count(old))
    try:
        path.write_text(before.replace(old, new))
        run = subprocess.run(["npx", "vitest", "run", "--maxWorkers=1", "--root", ".", test], cwd=COPY, capture_output=True, text=True, timeout=120)
    finally:
        path.write_text(before)
    out = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
    failed = sorted({line.strip()[:130] for line in out.splitlines() if re.match(r"\s*×\s", line)})
    print("RED  " if run.returncode else "GREEN", name, "|", len(failed), failed[:2], flush=True)
