"""T-052 S1 fix3: planted faults, one at a time. Each planted file is written back in `finally`.

Usage: python3 faults.py tag ...
"""
import os
import re
import subprocess
import sys
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
TEST = backend / "src/safety/erase/map.test.ts"
MAP = backend / "src/safety/erase/map.ts"
SQL42 = backend / "migrations/042_erase_ground.sql"
GUARD = [["src/safety/erase/map.test.ts"]]
# Two commands, so that the order of CI is certain: the larger suite commits the migrations, then comes the guard.
CI = [["src/consent-receipts.test.ts"], ["src/safety/erase/map.test.ts"]]
KINDS = "c.relkind IN ('r','p','m','f','v','S','i','I')"


def swap(old, new, path=TEST):
    return (path, old, new)


FAULTS = {
    "ordinary-database": (GUARD, [swap("testDatabaseUrl(guardDatabaseName())", "testDatabaseUrl()")]),
    "start-check-out": (GUARD, [swap("if (found.length) {", "if (found.length < 0) {")]),
    "schema-check-out": (GUARD, [swap("AND nspname !~ '^pg_'\n", "AND nspname !~ '^pg_' AND false\n")]),
    "relation-check-out": (GUARD, [swap(KINDS, "false")]),
    "only-kind-r": (GUARD, [swap(KINDS, "c.relkind = 'r'")]),
    "temp-schemas-counted": (GUARD, [swap("AND nspname !~ '^pg_'\n", "AND nspname !~ '^pg_(catalog|toast$)'\n")]),
    "temp-relations-ignored": (GUARD, [swap("AND n.nspname !~ '^pg_toast'", "AND n.nspname !~ '^pg_(toast|temp)'")]),
    "all-objects-named": (GUARD, [swap("found.slice(0, 5).join", "found.join")]),
    "error-wrap-out": (GUARD, [swap(
        "throw new Error(`${file} (the guard runs all migrations in one transaction): ${(error as Error).message}`, { cause: error });",
        "throw error;")]),
    "length-check-out": (GUARD, [swap("if (name.length > 63)", "if (name.length > 630)")]),
    "table-reason-out": (GUARD, [swap("expect(entry.reason.trim(),", 'expect("x",')]),
    "key-reason-out": (GUARD, [swap("expect(reason.trim(), `Give foreign key", 'expect("x", `Give foreign key')]),
    "column-reason-out": (GUARD, [swap("expect(reason.trim(), `Give ${table}.", 'expect("x", `Give ${table}.')]),
    "transaction-check-out": (GUARD, [swap(
        "if (await transaction() !== started) throw new Error(`${file}: a migration must not commit or roll back`);", "")]),
    "commit-for-rollback": (GUARD, [swap('await db.query("ROLLBACK");\n      // Finds',
                                         'await db.query("COMMIT");\n      // Finds')]),
    "own-drop-out": (GUARD, [swap("await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);", "")]),
    "ci-order": (CI, [(SQL42, None, "\nCREATE TABLE IF NOT EXISTS public.t052_s1f3_ci (account_id text, bio text);\n")]),
}


old = scratch / "old-guard.test.ts"
if old.exists():
    # The red commit's guard with the COMMIT case as it is now, without the real migrations.
    FAULTS["old-guard-commit"] = (GUARD, [swap(TEST.read_text(), old.read_text().replace(
        'checkMigrationScope(pool, [...migrations,\n      ["900_commit.sql"', 'checkMigrationScope(pool, [\n      ["900_commit.sql"', 1))])


def run(tag):
    commands, edits = FAULTS[tag]
    clean = {path: path.read_text() for path, _, _ in edits}
    outputs = []
    try:
        for path, anchor, new in edits:
            text = path.read_text()
            if anchor is None:
                path.write_text(text + new)
                continue
            if text.count(anchor) != 1:
                raise RuntimeError(f"{tag}: anchor found {text.count(anchor)} times in {path.name}")
            path.write_text(text.replace(anchor, new, 1))
        env = {key: value for key, value in os.environ.items() if key not in ("DATABASE_URL", "REDIS_URL")}
        env = {**env, "YAARIAN_TEST_DATABASE": "yaarian_t052s1f3_test", "NO_COLOR": "1"}
        for files in commands:
            outputs.append(subprocess.run(
                ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=2", *files], cwd=backend,
                env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False).stdout)
    finally:
        for path, text in clean.items():
            path.write_text(text)
    number = 1
    while (scratch / f"fault-{tag}-{number}.log").exists():
        number += 1
    (scratch / f"fault-{tag}-{number}.log").write_text("\n=====\n".join(outputs))
    for files, out in zip(commands, outputs):
        tests = re.search(r"^\s*Tests\s+(.*)$", out, re.M)
        failed = bool(re.search(r"^\s*(?:Tests|Test Files)\s+.*failed", out, re.M))
        colour = "NO RUN" if not tests else "red" if failed else "green"
        print(f"\n{tag} {files[0]}: {colour} | {tests.group(1) if tests else '?'}", flush=True)
        for line in list(dict.fromkeys(re.findall(r"^ FAIL  \S+ > (.*)$", out, re.M)))[:6]:
            print("   FAIL", line[:150])
        for line in list(dict.fromkeys(re.findall(r"^\s*((?:AssertionError|Error|error): .*)$", out, re.M)))[:4]:
            print("   ", line[:260], flush=True)


for name in sys.argv[1:]:
    run(name)
