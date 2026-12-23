"""Apply one mutant at a time to a scratch copy and run the slice's tests. Usage: mutate.py COPY PART(0|1)."""
import pathlib
import re
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parent
R = "src/calls/routes.ts"
T = "src/calls/terminal.ts"
MUTANTS = [
    ("reconcile: practice branch removed", R, "        WHEN kind = 'practice' THEN COALESCE(planned_end_at, '-infinity'::timestamptz)\n        ELSE '-infinity'::timestamptz\n", ""),
    ("readCall: practice branch removed", R, "          WHEN c.kind = 'practice' THEN COALESCE(c.planned_end_at, '-infinity'::timestamptz)\n          ELSE '-infinity'::timestamptz\n", ""),
    ("finishCall: no-row error removed", R, "  if (!updated) throw new Error(`finishCall updated no row for ${call.id} from state ${call.state}`);", "  if (!updated) return call;"),
    ("expireCall: time_up becomes lost", R, 'plannedPassed ? "time_up" : "lost"', '"lost"'),
    ("live action guard removed", R, '      if (call.kind !== "friend" && action !== "end") throw new HttpError(409, "conflict");\n', ""),
    ("finishCall practice: old state removed", R, "WHERE id = $1 AND state = $2 RETURNING *`,", "WHERE id = $1 AND $2::text IS NOT NULL RETURNING *`,"),
    ("reconcile: ELSE only removed", R, "THEN COALESCE(planned_end_at, '-infinity'::timestamptz)\n        ELSE '-infinity'::timestamptz\n", "THEN COALESCE(planned_end_at, '-infinity'::timestamptz)\n"),
    ("readCall: ELSE only removed", R, "THEN COALESCE(c.planned_end_at, '-infinity'::timestamptz)\n          ELSE '-infinity'::timestamptz\n", "THEN COALESCE(c.planned_end_at, '-infinity'::timestamptz)\n"),
    ("terminal guard removed", T, '  if (call.kind !== "friend" && action !== "end") throw new HttpError(409, "conflict");\n', ""),
    ("hang-up cause dropped", R, 'fresh, "hangup", "hangup")', 'fresh, "hangup")'),
    ("friend rows also get ended_at and end_kind", R, "const updated = call.kind === \"friend\"\n", "const updated = (call.kind as string) === \"never\"\n"),
    ("expireCall: no-row error removed", R, "  if (!updated) throw new Error(`expireCall updated no row for ${call.id}`);", "  if (!updated) return call;"),
]
copy, part = sys.argv[1], int(sys.argv[2])
base = ROOT / copy
for name, file, old, new in MUTANTS[part::2]:
    path = base / file
    original = (ROOT / "head" / file).read_text()
    assert original.count(old) >= 1, f"not found: {name}"
    path.write_text(original.replace(old, new, 1))
    run = subprocess.run(["npx", "vitest", "run", "--maxWorkers=1", "src/calls-kind.test.ts", "src/lock-sites.one-live-call.test.ts"],
                         cwd=base, capture_output=True, text=True, timeout=90)
    path.write_text(original)
    text = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
    failed = sorted({line.strip()[:150] for line in text.splitlines() if re.match(r"\s*(FAIL|×)\s", line)})
    print(("KILLED  " if run.returncode else "SURVIVED"), name, *failed, sep="\n    ", flush=True)
