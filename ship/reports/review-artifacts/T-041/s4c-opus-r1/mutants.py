"""One planted fault at a time in a scratch copy. Usage: python3 -I mutants.py m1|m2 (each copy runs its own half)."""
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
COPY = HERE / sys.argv[1]
A, J, W, APP = "src/rooms/attendance.ts", "src/rooms/join-check.ts", "src/rooms/webhook.ts", "src/app.ts"
ATT, KIND = "src/attendance.test.ts", "src/rooms-kind.test.ts"
LOGGED = "firstRefusal(services, step.target)"

FAULTS: list[tuple[str, str, str, str, str]] = [
    ("no savepoint", ATT, A, '    await db.query("ROLLBACK TO SAVEPOINT attendance");\n    return false;', "    return false;"),
    ("leave without the room SID", ATT, A, "AND a.room_sid = $2 AND a.participant_sid = $3", "AND $2::text IS NOT NULL AND a.participant_sid = $3"),
    ("leave without the connection", ATT, A, "AND a.participant_sid = $3 AND", "AND $3::text IS NOT NULL AND"),
    ("a second leave overwrites the first", ATT, A, "a.participant_sid = $3 AND a.left_at IS NULL", "a.participant_sid = $3"),
    ("no cap at the end of the call", ATT, A, "LEAST(clock_timestamp(), COALESCE(c.ended_at, 'infinity'))", "clock_timestamp()"),
    ("leave marked unknown", ATT, A, "left_source = 'event'", "left_source = 'unknown'"),
    ("no 60 s wait", ATT, A, "LEAVE_WAIT_SECONDS = 60", "LEAVE_WAIT_SECONDS = 0"),
    ("closing pass marks event", ATT, A, "left_source = 'unknown'", "left_source = 'event'"),
    ("closing pass overwrites closed rows", ATT, A, "a.left_at IS NULL AND c.ended_at <", "c.ended_at <"),
    ("closing pass not wired", ATT, APP, "          await closeUnknownAttendance(maintenancePool);\n", ""),
    ("warning not wired", ATT, APP, "    warnAttendanceUnwritten: logging.warnAttendanceUnwritten,\n", ""),
    ("rows for friend calls", ATT, J, 'call.kind === "practice" && !await openAttendance', "!await openAttendance"),
    ("failed leave answered 400", ATT, W, ".catch(() => logging.warnAttendanceUnwritten())", ""),
    ("failed leave says nothing", ATT, W, ".catch(() => logging.warnAttendanceUnwritten())", ".catch(() => undefined)"),
    ("caller recorded for both", ATT, J, "accountId: party!.account_id", "accountId: call.caller"),
    ("every decision logs", KIND, J, LOGGED, "true"),
    ("memory keyed by the room only", KIND, J, "JSON.stringify([roomSid, participantSid])", "JSON.stringify([roomSid])"),
    ("memory keyed by the person's connection only", KIND, J, "JSON.stringify([roomSid, participantSid])", "JSON.stringify([participantSid])"),
    ("memory without a limit where it is used", KIND, J, "JSON.stringify([roomSid, participantSid]), MAX_LOGGED_REFUSALS", "JSON.stringify([roomSid, participantSid]), Infinity"),
    ("refusal logged before the commit", KIND, J, "      if (!result) throw new JoinCheckError();\n      // A room_started",
     '      if (!result) throw new JoinCheckError();\n      if (result.outcome === "denied" && result.refusal && firstRefusal(services, result.target)) services.warnJoinRefused?.(result.refusal);\n      // A room_started'),
    ("joined time later than the row's leave guard", ATT, A, "GREATEST(a.joined_at, c.ended_at)", "c.ended_at"),
    ("no guard in the leave", ATT, A, "GREATEST(a.joined_at, LEAST(clock_timestamp(), COALESCE(c.ended_at, 'infinity')))", "LEAST(clock_timestamp(), COALESCE(c.ended_at, 'infinity'))"),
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
    failed = sorted({line.strip()[:110] for line in out.splitlines() if re.match(r"\s*×\s", line)})
    print("RED  " if run.returncode else "GREEN", name, "|", len(failed), failed[:1], flush=True)
