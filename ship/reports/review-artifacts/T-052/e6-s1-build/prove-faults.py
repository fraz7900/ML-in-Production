"""Run one mutation at a time against a fresh migrated schema in the S1 database."""

import os
import subprocess
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
map_file = backend / "src/safety/erase/map.ts"
test_file = map_file.with_suffix(".test.ts")

faults = [
    ("missing-table", map_file,
     '  schema_migrations: {\n    disposition: "stays", reason: "Record which migrations have run.", emptiedBy: null, countBeforeFinish: false,\n    columns: [[["filename"], "stays", "Version-controlled migration filename.", "sampled"]],\n  },\n',
     "", "Add table schema_migrations to safety/erase/map.ts"),
    ("missing-column", map_file, '["sent_at"], "goes", "Message time goes with the chat."',
     '[], "goes", "Message time goes with the chat."', '"messages.sent_at"'),
    ("missing-fk", map_file,
     '      messages_friendship_id_fkey: ["friendship_id → friendships(id)", "goes", "Remove messages before the bare friendship."],\n',
     "", '"messages.messages_friendship_id_fkey"'),
    ("phantom-column", map_file, '["sent_at"], "goes", "Message time goes with the chat."',
     '["sent_at", "phantom_column"], "goes", "Message time goes with the chat."',
     "Remove absent or duplicate column messages.phantom_column from safety/erase/map.ts"),
    ("text-samples", test_file, 'it("names exactly the migrated columns and prevents sensitive text samples", async () => {',
     'it("names exactly the migrated columns and prevents sensitive text samples", async () => {\n'
     '    await suite.pool.query("ALTER TABLE messages ALTER COLUMN text SET STATISTICS 100");',
     "Disable statistics for messages.text in a migration per safety/erase/map.ts"),
    ("unlisted-expression", test_file, 'it("names exactly the migrated index expressions and checks their statistics", async () => {',
     'it("names exactly the migrated index expressions and checks their statistics", async () => {\n'
     '    await suite.pool.query("CREATE INDEX messages_sample_fault ON messages (lower(text))");',
     '"messages.messages_sample_fault.1"'),
    ("blank-sample-reason", map_file, '"Validated numeric app version.", "sampled"',
     '"", "sampled"', "Explain the statistics decision for accounts.client_version in safety/erase/map.ts"),
    ("missing-column-step", map_file, '"Opaque account id from the accepted question.", "sampled", "chat"',
     '"Opaque account id from the accepted question.", "sampled"',
     "Give friendships.opener_asked_by its own erasure step in safety/erase/map.ts"),
    ("uncounted-table", map_file, 'ended chat.", emptiedBy: "chat", countBeforeFinish: true',
     'ended chat.", emptiedBy: "chat", countBeforeFinish: false',
     "Count messages before completion or explain its countExemption in safety/erase/map.ts"),
]

for tag, path, original, mutation, diagnostic in faults:
    clean = path.read_text()
    if clean.count(original) != 1:
        raise RuntimeError(f"{tag}: expected exactly one mutation target")
    try:
        path.write_text(clean.replace(original, mutation, 1))
        result = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=2",
             "src/safety/erase/map.test.ts"],
            cwd=backend,
            env={**os.environ, "YAARIAN_TEST_DATABASE": "yaarian_t052s1_test"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
        )
        (scratch / f"{tag}.log").write_text(result.stdout)
        summary = "2 failed | 4 passed" if tag == "missing-table" else "1 failed | 5 passed"
        if result.returncode != 1 or diagnostic not in result.stdout or summary not in result.stdout:
            raise RuntimeError(f"{tag}: expected one failure with {diagnostic!r}; see {tag}.log")
        print(f"{tag}: {diagnostic}", flush=True)
    finally:
        path.write_text(clean)
