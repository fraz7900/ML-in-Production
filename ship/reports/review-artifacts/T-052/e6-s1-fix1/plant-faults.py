"""Plant one fault at a time and verify its guard's diagnostic."""

import os
import subprocess
import sys
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
migration = backend / "migrations/042_erase_ground.sql"
map_file = backend / "src/safety/erase/map.ts"
cases = [
    ("other-schema", migration, "\nCREATE SCHEMA fault_schema;\n", "keeps migrations inside", "extend the map before using another schema"),
    ("search-path", migration, '\nSET LOCAL "search_path" TO public;\n', "keeps migrations inside", "extend the map before using another schema"),
    ("qualified-create", migration, '\nCREATE /* comment */ TABLE IF NOT EXISTS "public" . "fault_data" (id int);\n',
     "keeps migrations inside", "extend the map before using another schema"),
    ("qualified-alter", migration, '\nALTER TABLE ONLY "public"."accounts" ADD COLUMN fault text;\n',
     "keeps migrations inside", "extend the map before using another schema"),
    ("quoted-comment-marker", migration, "\nSELECT '--'; CREATE TABLE public.fault_data (id int);\n",
     "keeps migrations inside", "extend the map before using another schema"),
    ("re-export", map_file, '\nexport { endedForGoodAtSql } from "./ended.js";\n',
     "keeps the erasure map as plain data", "Export only literal eraseMap data and its types"),
    ("condition-in-valid-shape", map_file, (
        'Keep the deletion receipt and deadline.',
        'Keep the deletion receipt and deadline. LEAST(a.REMOVED_AT, b.Closed_At)',
    ), "keeps the erasure map as plain data", "Keep the end condition out of the erasure map"),
    ("foreign-table", migration, '\nCREATE FOREIGN DATA WRAPPER fault_wrapper; CREATE SERVER fault_server '
     'FOREIGN DATA WRAPPER fault_wrapper; CREATE FOREIGN TABLE fault_foreign (id integer) SERVER fault_server;\n',
     "names exactly the migrated tables", "fault_foreign: extend the map first"),
    ("handle-expression-samples", migration, '\nALTER INDEX accounts_handle ALTER COLUMN 1 SET STATISTICS 100;\n',
     "names exactly the migrated index expressions", "Disable statistics for accounts.accounts_handle.1"),
    ("unknown-sample-kind", map_file, (
        '"Validated numeric app version.", ["sampled", "number-time"]',
        '"Validated numeric app version.", ["sampled", "anything"]',
    ), "names exactly the migrated columns", "Give accounts.client_version a statistics word"),
]

for tag, path, edit, test, diagnostic in cases:
    if sys.argv[1:] and tag not in sys.argv[1:]:
        continue
    clean = path.read_text()
    if isinstance(edit, tuple):
        old, new = edit
        if clean.count(old) != 1:
            raise RuntimeError(f"{tag}: expected exactly one mutation target")
        planted = clean.replace(old, new, 1)
    else:
        planted = clean + edit
    try:
        path.write_text(planted)
        result = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=2",
             "src/safety/erase/map.test.ts", "--testNamePattern", test],
            cwd=backend, env={**os.environ, "YAARIAN_TEST_DATABASE": "yaarian_t052s1f_test"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
        )
        (scratch / f"fault-{tag}.log").write_text(result.stdout)
        if result.returncode != 1 or diagnostic not in result.stdout:
            raise RuntimeError(f"{tag}: expected {diagnostic!r}; see fault-{tag}.log")
        print(f"{tag}: {diagnostic}", flush=True)
    finally:
        path.write_text(clean)
