"""T-052 S1 round 4 (Opus): planted faults in a COPY of the backend; no tracked file is touched.

Usage: python3 lab.py <lane> <tag> [<tag> ...]     DB=<name> chooses the database (default yaarian_t052s1r4o_test)
"""
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

scratch = Path(__file__).resolve().parent
yaarian = scratch.parents[1] / "projects/yaarian"
source = yaarian / "services/backend"
TEST = "src/safety/erase/map.test.ts"
SQL42 = "migrations/042_erase_ground.sql"
SQL41 = sorted(p.name for p in (source / "migrations").glob("041_*.sql"))[0]
DB = os.environ.get("DB", "yaarian_t052s1r4o_test")
if not re.fullmatch(r"yaarian_t052s1r4o[a-z0-9_]*_test", DB):
    raise SystemExit("not my database")
OTHER = "src/pr153-astra-1401.test.ts"  # the smallest suite that commits the migrations in the ordinary database


def sql(text, file=SQL42):
    return (file, None, "\n" + text + "\n")


def swap(old, new):
    return (TEST, old, new)


TABLE = "(account_id text, bio text)"
# tag: (files run one after the other, edits)
FAULTS = {
    "clean": ([TEST], []),
    # 1070: another suite commits the planted migration first, then the guard. Forms of round 3, then my own.
    "r3-table": ([OTHER, TEST], [sql(f"CREATE TABLE IF NOT EXISTS public.r4_bio_log {TABLE};")]),
    "r3-schema": ([OTHER, TEST], [sql("CREATE SCHEMA IF NOT EXISTS r4_archive; CREATE TABLE IF NOT EXISTS r4_archive.old AS SELECT id, bio FROM accounts;")]),
    "r3-view": ([OTHER, TEST], [sql("CREATE OR REPLACE VIEW public.r4_view AS SELECT 1 AS id;")]),
    "own-sequence": ([OTHER, TEST], [sql("CREATE SEQUENCE IF NOT EXISTS public.r4_seq;")]),
    "own-matview": ([OTHER, TEST], [sql("CREATE MATERIALIZED VIEW IF NOT EXISTS public.r4_mat AS SELECT 1 AS id;")]),
    "own-do-block": ([OTHER, TEST], [sql("DO $$ BEGIN IF to_regclass('public.r4_do') IS NULL THEN CREATE TABLE public.r4_do (bio text); END IF; END $$;")]),
    "own-duplicate-caught": ([OTHER, TEST], [sql("DO $$ BEGIN CREATE TABLE public.r4_dup (bio text); EXCEPTION WHEN duplicate_table THEN NULL; END $$;")]),
    "own-partition": ([OTHER, TEST], [sql("CREATE TABLE IF NOT EXISTS public.r4_part (id int) PARTITION BY RANGE (id); CREATE TABLE IF NOT EXISTS public.r4_part_1 PARTITION OF public.r4_part FOR VALUES FROM (1) TO (2);")]),
    "own-lock-block": ([OTHER, TEST], [sql("CREATE TABLE IF NOT EXISTS public.suite_lock_block (block int PRIMARY KEY, schema_name text NOT NULL);")]),
    # Ordinary migrations that must pass.
    "ordinary": ([TEST], [sql("""CREATE INDEX IF NOT EXISTS r4_index ON reports (created_at);
SET LOCAL lock_timeout = '2s';
DO $$ BEGIN PERFORM 1; EXCEPTION WHEN OTHERS THEN RAISE; END $$;
CREATE TEMP TABLE todo ON COMMIT DROP AS SELECT id FROM accounts; DROP TABLE todo;
CREATE OR REPLACE FUNCTION r4_touch() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;
CREATE TRIGGER r4_touch BEFORE UPDATE ON reports FOR EACH ROW EXECUTE FUNCTION r4_touch();""")]),
    "temp-stays": ([TEST], [sql("CREATE TEMP TABLE r4_todo AS SELECT id FROM accounts;", f"migrations/{SQL41}")]),
    # 1071: a migration that commits; before it, one that saves something outside.
    "commits": ([TEST, TEST], [sql("BEGIN; CREATE INDEX r4_i ON reports (created_at); COMMIT;", f"migrations/{SQL41}")]),
    "commits-outside": ([TEST, TEST], [sql("CREATE TABLE IF NOT EXISTS public.r4_left (bio text); COMMIT;", f"migrations/{SQL41}")]),
    "commits-and-begins": ([TEST], [sql("COMMIT; BEGIN;", f"migrations/{SQL41}")]),
    "rolls-back": ([TEST], [sql("ROLLBACK;", f"migrations/{SQL41}")]),
    "commits-then-fails": ([TEST], [sql("COMMIT; SELECT 1/0;", f"migrations/{SQL41}")]),
    # A commit saves a type, which the check at the start does not look for; then the author takes the COMMIT out.
    "type-commits": ([TEST], [sql("CREATE TYPE public.r4_kind AS ENUM ('a'); COMMIT;", f"migrations/{SQL41}")]),
    "type-repaired": ([TEST], [sql("CREATE TYPE public.r4_kind AS ENUM ('a');", f"migrations/{SQL41}")]),
    # 1072
    "enum": ([TEST], [sql("CREATE TYPE r4_kind AS ENUM ('a');", f"migrations/{SQL41}"),
                      sql("ALTER TYPE r4_kind ADD VALUE 'b'; CREATE TABLE r4_uses (k r4_kind DEFAULT 'b');")]),
    # Faults in the guard.
    "lock-out": ([TEST], [swap('await db.query("SELECT pg_advisory_lock(786195052)");', "")]),
    "release-kept": ([TEST], [swap("finally { db.release(true); }", "finally { db.release(); }")]),
    "public-excused": ([TEST], [swap("WHERE n.nspname NOT IN ($1, 'pg_catalog'", "WHERE n.nspname NOT IN ($1, 'public', 'pg_catalog'")]),
    "check-before-files": ([TEST], [swap("const made = await outsideObjects(db, schema);", "const made = (await outsideObjects(db, schema)).slice(0, 0);")]),
    "path-check-out": ([TEST], [swap("toBe(schema);\n    } finally", "toBeTruthy();\n    } finally")]),
    "transaction-once": ([TEST], [swap("if (await transaction() !== started) throw", "if (file === '' && await transaction() !== started) throw")]),
    "own-drop-out": ([TEST], [swap("await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);", "")]),
    "commit-for-rollback": ([TEST], [swap('await db.query("ROLLBACK");\n      // Finds', 'await db.query("COMMIT");\n      // Finds')]),
}


def make(lane):
    root = scratch / "lab" / lane
    backend = root / "services/backend"
    if not backend.exists():
        backend.mkdir(parents=True)
        (root / "node_modules").symlink_to(yaarian / "node_modules")
        (backend / "node_modules").symlink_to(source / "node_modules")
        for path in yaarian.glob("tsconfig*.json"):
            shutil.copy2(path, root / path.name)
        for path in source.glob("*.*"):
            if path.is_file():
                shutil.copy2(path, backend / path.name)
        for name in ("src", "migrations", "test-fixtures"):
            shutil.copytree(source / name, backend / name, ignore=shutil.ignore_patterns("zz-*"))
    return backend


def environment():
    env = {k: v for k, v in os.environ.items() if k not in ("DATABASE_URL", "REDIS_URL", "YAARIAN_DB_TESTS")}
    return {**env, "YAARIAN_TEST_DATABASE": DB, "NO_COLOR": "1"}


def command(files, workers=1):
    return ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", f"--maxWorkers={workers}", "--reporter=verbose", *files]


def report(tag, out, seconds=None):
    tests = re.search(r"^\s*Tests\s+(.*)$", out, re.M)
    failed = re.search(r"^\s*(?:Tests|Test Files)\s+.*failed", out, re.M)
    loaded = "loaded" if f"LAB {tag} " in out else "NOT SHOWN LOADED"
    colour = "NO RUN" if not tests else "RED" if failed else "green"
    print(f"\n{tag}: {colour} | {tests.group(1) if tests else '?'} | {loaded} | {re.search(r'Duration.*', out).group(0)[:40] if 'Duration' in out else ''}", flush=True)
    for line in list(dict.fromkeys(re.findall(r"^ FAIL  \S+ > (.*)$", out, re.M)))[:4]:
        print("   FAIL", line[:130])
    for line in list(dict.fromkeys(re.findall(r"^\s*((?:AssertionError|Error|error): .*)$", out, re.M)))[:4]:
        print("   ", line[:330], flush=True)


def run(lane, tag):
    files, edits = FAULTS[tag]
    backend = make(lane)
    touched = {TEST, *(path for path, _, _ in edits)}
    try:
        for path, anchor, new in edits:
            text = (backend / path).read_text()
            if anchor is not None and text.count(anchor) != 1:
                raise SystemExit(f"{tag}: anchor found {text.count(anchor)} times")
            (backend / path).write_text(text + new if anchor is None else text.replace(anchor, new, 1))
        # A line in the output that only this planted copy can print.
        with (backend / TEST).open("a") as out:
            out.write(f'\nit("LAB {tag} is loaded", () => {{}});\n')
        for number, file in enumerate(files, 1):
            # A fault in a migration shows in the guard's first case and in the comparison of tables; one in the guard: all cases.
            only = ["-t", "keeps migrations inside|names exactly the migrated tables|LAB"] \
                if file == TEST and edits and edits[0][0] != TEST and "ALL" not in os.environ else []
            out = subprocess.run(command([file, *only]), cwd=backend, env=environment(), stdout=subprocess.PIPE,
                                 stderr=subprocess.STDOUT, text=True, check=False).stdout
            (scratch / f"fault-{tag}-{number}.log").write_text(out)
            report(tag if file == TEST else f"{tag} (first {file})", out)
    finally:
        for path in touched:
            shutil.copy2(source / path, backend / path)


if __name__ == "__main__":
    for name in sys.argv[2:]:
        run(sys.argv[1], name)
