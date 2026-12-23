"""The leave as it was before the fix pass: no short limits at all, 2 s for a statement."""
import re
import subprocess
from pathlib import Path

COPY = Path(__file__).resolve().parent / "m1"
path = COPY / "src/rooms/attendance.ts"
before = path.read_text()
first = "  await transact(pool, async (db) => {\n    await db.query(SET_LIMITS, RECORD_LIMITS);\n"
second = "}, { statementTimeoutMs: RECORD_STATEMENT_TIMEOUT_MS });"
assert before.count(first) == 1 and before.count(second) == 1
try:
    path.write_text(before.replace(first, "  await transact(pool, async (db) => {\n").replace(second, "}, { statementTimeoutMs: 2_000 });"))
    run = subprocess.run(["npx", "vitest", "run", "--maxWorkers=1", "--root", ".", "src/attendance.test.ts", "-t", "S4c-7"],
                         cwd=COPY, capture_output=True, text=True, timeout=100)
finally:
    path.write_text(before)
out = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
print("RED" if run.returncode else "GREEN", [line.strip()[:130] for line in out.splitlines() if re.match(r"\s*×\s", line)])
