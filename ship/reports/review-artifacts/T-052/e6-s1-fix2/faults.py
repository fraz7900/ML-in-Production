import os
import subprocess
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
test = backend / "src/safety/erase/map.test.ts"
faults = [
    ("no-observer", "const observed = await catalog(pool);", "const observed = new Map();",
     "keeps migrations inside", "migration objects outside the test schema"),
    ("no-schema-check", "FROM pg_namespace WHERE nspname <> $1", "FROM pg_namespace WHERE false",
     "rejects extra schema", 'promise resolved "undefined"'),
    ("no-path-check", 'expect(path.rows[0]?.search_path, "Migrations must leave search_path set to the test schema").toBe(schema);',
     "", "rejects only search path", 'promise resolved "undefined"'),
    ("no-column-reason", 'expect(reason.trim(), `Give ${table}.${names.join(", ")} a reason in ${mapPath}`).not.toBe("");',
     "", "rejects a blank reason", "to throw an error"),
    ("no-order-check", "earlier >= 0 && earlier < removal", "earlier >= 0 && earlier !== removal",
     "rejects a later clearing step", "to throw an error"),
    ("no-protected-name-check", "expect(actual.has(name), `Protected column ${name} is missing. Carry its statistics protection over to the new name.`).toBe(true);",
     "", "rejects renamed protected column", 'promise resolved "undefined"'),
]
for name, before, after, case, diagnostic in faults:
    clean = test.read_text()
    if clean.count(before) != 1:
        raise RuntimeError(f"{name}: mutation anchor did not match exactly once")
    try:
        test.write_text(clean.replace(before, after, 1))
        result = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=2",
             "src/safety/erase/map.test.ts", "--testNamePattern", case],
            cwd=backend, env={**os.environ, "YAARIAN_TEST_DATABASE": "yaarian_t052s1f2_test"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
        )
        (scratch / f"{name}.log").write_text(result.stdout)
        if result.returncode != 1 or diagnostic not in result.stdout or "1 failed | 27 skipped" not in result.stdout:
            raise RuntimeError(f"{name}: inspect {name}.log for the missing failure")
        print(f"{name}: {diagnostic}", flush=True)
    finally:
        test.write_text(clean)
