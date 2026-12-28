import os
import subprocess
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
route = backend / "src/safety/routes.ts"
migration = backend / "migrations/043_report_call_facts.sql"
faults = [
    ("creation-time", route, "COALESCE(c.accepted_at, c.created_at)::text", "c.created_at::text", '"exact": false'),
    ("swapped-caller", route, "AS answered, c.caller", "AS answered, c.callee AS caller", '"call_caller":'),
    ("missing-backfill", migration,
     """UPDATE reports r SET call_kind = c.kind, call_at = COALESCE(c.accepted_at, c.created_at),
  call_answered = c.accepted_at IS NOT NULL, call_caller = c.caller
FROM calls c WHERE r.call_id = c.id;""", "", '"call_kind": null'),
]
for name, path, before, after, diagnostic in faults:
    source = path.read_text()
    if source.count(before) != 1:
        raise RuntimeError(f"{name}: mutation anchor did not match exactly once")
    try:
        path.write_text(source.replace(before, after, 1))
        result = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=2",
             "src/safety/erase/report-call-facts.test.ts"],
            cwd=backend, env={**os.environ, "YAARIAN_TEST_DATABASE": "yaarian_t052s2a_test"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
        )
        (scratch / f"{name}.log").write_text(result.stdout)
        if result.returncode != 1 or diagnostic not in result.stdout or "AssertionError" not in result.stdout:
            raise RuntimeError(f"{name}: expected the fact mismatch in {name}.log")
        print(f"{name}: {diagnostic}", flush=True)
    finally:
        path.write_text(source)
