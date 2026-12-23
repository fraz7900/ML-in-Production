"""One planted fault at a time in a scratch copy. Usage: python3 -I mutants.py m1|m2 (each copy runs its own half)."""
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
COPY = HERE / sys.argv[1]
A, J, W, APP = "src/rooms/attendance.ts", "src/rooms/join-check.ts", "src/rooms/webhook.ts", "src/app.ts"
LIMITS = "[String(RECORD_LOCK_TIMEOUT_MS), String(RECORD_STATEMENT_TIMEOUT_MS)]"
TRANSACT = "  await transact(pool, async (db) => {\n    await db.query(SET_LIMITS, RECORD_LIMITS);\n    await db.query(`UPDATE call_attendance a SET left_source = "
SKIP = "deadline - joinClock.now() >= RECORD_NEEDS_JOIN_TIME_MS && "

FAULTS: list[tuple[str, str, str, str]] = [
    ("no lock limit anywhere", A, LIMITS, '["0", String(RECORD_STATEMENT_TIMEOUT_MS)]'),
    ("late join still writes its record", J, SKIP, ""),
    ("leave without the short limits", A, TRANSACT + "'event'", TRANSACT.replace("    await db.query(SET_LIMITS, RECORD_LIMITS);\n", "") + "'event'"),
    ("closing pass without the short limits", A, TRANSACT + "'unknown'", TRANSACT.replace("    await db.query(SET_LIMITS, RECORD_LIMITS);\n", "") + "'unknown'"),
    ("record without a lock limit only", A, "    await db.query(SET_LIMITS, RECORD_LIMITS);\n    await db.query(`INSERT", '    await db.query(SET_LIMITS, ["0", "500"]);\n    await db.query(`INSERT'),
    ("limit of 500 ms for a late join", A, "RECORD_NEEDS_JOIN_TIME_MS = 1_000", "RECORD_NEEDS_JOIN_TIME_MS = 500"),
    ("limit of 3,000 ms for a late join", A, "RECORD_NEEDS_JOIN_TIME_MS = 1_000", "RECORD_NEEDS_JOIN_TIME_MS = 3_000"),
    ("limit of 700 ms for a late join", A, "RECORD_NEEDS_JOIN_TIME_MS = 1_000", "RECORD_NEEDS_JOIN_TIME_MS = 700"),
    ("no bound on the closing pass", A, "CLOSING_PASS_ROWS = 200", "CLOSING_PASS_ROWS = 200_000"),
    ("closing pass overwrites a leave", A, "WHERE c.id = a.call_id AND a.left_at IS NULL AND (a.call_id", "WHERE c.id = a.call_id AND (a.call_id"),
    ("a skipped record logs nothing", J, "if (!written) services", "if (!written && deadline - joinClock.now() >= 1_000) services"),
    ("leave not capped at the end", A, "LEAST(clock_timestamp(), COALESCE(c.ended_at, 'infinity'))", "clock_timestamp()"),
    ("leave without the room SID", A, " AND a.room_sid = $2", " AND $2::text IS NOT NULL"),
    ("closing pass does not wait 60 s", A, "LEAVE_WAIT_SECONDS = 60", "LEAVE_WAIT_SECONDS = 0"),
    ("limits not put back", A, "    await db.query(SET_LIMITS, [before.lock, before.statement]);\n", ""),
    ("rows for friends too", J, 'if (call.kind === "practice") {', "if (call.id) {"),
]

for name, file, old, new in FAULTS[int(sys.argv[1] == "m2")::2]:
    path = COPY / file
    before = path.read_text()
    if before.count(old) != 1:
        print("NOT PLANTED", name, before.count(old), flush=True)
        continue
    try:
        path.write_text(before.replace(old, new))
        run = subprocess.run(["npx", "vitest", "run", "--maxWorkers=1", "--root", ".", "src/attendance.test.ts"], cwd=COPY, capture_output=True, text=True, timeout=200)
    finally:
        path.write_text(before)
    out = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
    failed = sorted({line.strip()[:170] for line in out.splitlines() if re.match(r"\s*×\s", line)})
    print("RED  " if run.returncode else "GREEN", name, "|", len(failed), failed[:3], flush=True)
