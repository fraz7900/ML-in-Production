"""Opus delta review of T-052 S1 at 3d222b2a: my own attempts, one at a time.

SQL is appended to migration 042 (or 041), so the guard and every other suite get it as they would get a new file. Each
planted file is written back in `finally`. `expected`: what a right guard does ("red" or "green").
Usage: python3 faults.py tag ...
"""
import os
import re
import subprocess
import sys
from pathlib import Path

scratch = Path(__file__).resolve().parent
# LANE=lane1 or lane2 plants in a copy under the scratch folder, so that two lanes never touch each other's files.
LANE = os.environ.get("LANE")
backend = (scratch / LANE if LANE else scratch.parents[1]) / "projects/yaarian/services/backend"
MAP = backend / "src/safety/erase/map.ts"
TEST = backend / "src/safety/erase/map.test.ts"
SQL42 = backend / "migrations/042_erase_ground.sql"
SQL41 = backend / "migrations/041_empty_bio_action.sql"
GUARD = ["src/safety/erase/map.test.ts"]
BESIDE = ["src/safety/erase/f6b-hold.test.ts", *GUARD]


def sql(text, path=SQL42):
    return (path, None, "\n" + text + "\n")


def swap(old, new, path=TEST):
    return (path, old, new)


FDW = ("CREATE FOREIGN DATA WRAPPER t052_fdw; CREATE SERVER t052_srv FOREIGN DATA WRAPPER t052_fdw; "
       "CREATE FOREIGN TABLE public.t052_ft (id int) SERVER t052_srv;")
INE = "CREATE TABLE IF NOT EXISTS public.t052_push_tokens (account_id text, token text NOT NULL, bio text);"
INE2 = "CREATE TABLE IF NOT EXISTS public.t052_device_notes (account_id text, bio text);"
SCH = "CREATE SCHEMA IF NOT EXISTS t052_archive; CREATE TABLE IF NOT EXISTS t052_archive.old_accounts AS SELECT id, bio FROM accounts;"
VIEW = "CREATE OR REPLACE VIEW public.t052_people AS SELECT 'x'::text AS bio;"
RENAMED = "CREATE TABLE t052_moved (bio text); ALTER TABLE t052_moved SET SCHEMA public;"

OLD = (TEST, TEST.read_text(), (scratch / "old-map.test.ts").read_text())
INE3 = "CREATE TABLE IF NOT EXISTS public.t052_bio_history (account_id text, bio text, changed_at timestamptz NOT NULL DEFAULT now());"
INE4 = INE3.replace("bio_history", "bio_archive")
SQL40 = backend / "migrations/040_bio_and_opener.sql"

FAULTS = {
    "clean": ("green", GUARD, []),
    # The order of a real run: some other suite has migrated the database first, then comes the guard, for the first time.
    "ine3-other-suite-first": ("green", ["src/safety/erase/f6b-hold.test.ts"], [sql(INE3)]),
    "ine3-then-the-guard": ("red", GUARD, [sql(INE3)]),
    "ine3-old-guard": ("red", GUARD, [sql(INE3), OLD]),
    # As in CI: no stored timings, so the larger file runs first (36 database suites are larger than the map test).
    "ine5-ci-order": ("red", ["src/consent-receipts.test.ts", *GUARD], [sql(INE3.replace("bio_history", "bio_log_two"))]),
    "ine4-all-of-safety":("red", ["src/safety/"], [sql(INE4)]),
    "enum-three-files": ("green", GUARD, [sql("CREATE TYPE t052_mood AS ENUM ('a');", SQL40), sql("ALTER TYPE t052_mood ADD VALUE 'b';", SQL41),
                                          sql("ALTER TABLE staff_log DROP CONSTRAINT IF EXISTS t052_x; DO $$ BEGIN PERFORM 'b'::t052_mood; END $$;")]),
    # 930: my own forms, plain ones first
    "set-schema": ("red", GUARD, [sql(RENAMED)]),
    "partitioned": ("red", GUARD, [sql("CREATE TABLE public.t052_part (id int, at date) PARTITION BY RANGE (at);")]),
    "foreign": ("red", GUARD, [sql(FDW)]),
    "view": ("red", GUARD, [sql("CREATE VIEW public.t052_view AS SELECT 1 AS id;")]),
    "matview": ("red", GUARD, [sql("CREATE MATERIALIZED VIEW public.t052_mat AS SELECT 1 AS id;")]),
    "sequence": ("red", GUARD, [sql("CREATE SEQUENCE public.t052_seq;")]),
    "unlogged-like": ("red", GUARD, [sql("CREATE UNLOGGED TABLE public.t052_like (LIKE accounts INCLUDING ALL);")]),
    # 930: the same table after another suite has migrated this database
    "if-not-exists-1": ("red", GUARD, [sql(INE)]),
    "if-not-exists-2": ("red", GUARD, [sql(INE)]),
    "if-not-exists-beside": ("red", BESIDE, [sql(INE2)]),
    "if-not-exists-safety": ("red", ["src/safety/"], [sql(INE)]),
    "schema-ine-1": ("red", GUARD, [sql(SCH)]),
    "schema-ine-2": ("red", GUARD, [sql(SCH)]),
    "replace-view-1": ("red", GUARD, [sql(VIEW)]),
    "replace-view-2": ("red", GUARD, [sql(VIEW)]),
    # one transaction for all, and other differences from the server
    "temp-dropped": ("green", GUARD, [sql("CREATE TEMP TABLE todo AS SELECT id FROM accounts; DROP TABLE todo;")]),
    "temp-on-commit-drop": ("green", GUARD, [sql("CREATE TEMP TABLE todo ON COMMIT DROP AS SELECT id FROM accounts;")]),
    "set-local-timeout": ("green", GUARD, [sql("SET LOCAL lock_timeout = '2s'; SET LOCAL statement_timeout = '30s';", SQL41)]),
    "set-local-path": ("green", GUARD, [sql("SET LOCAL search_path = pg_catalog;")]),
    "own-commit": ("red", GUARD, [sql("BEGIN; CREATE TABLE IF NOT EXISTS t052_commit (id int); COMMIT;")]),
    "enum-added": ("green", GUARD, [sql("CREATE TYPE t052_mood AS ENUM ('a');", SQL41),
                                    sql("ALTER TYPE t052_mood ADD VALUE 'b'; CREATE FUNCTION t052_f() RETURNS t052_mood LANGUAGE SQL AS $$ SELECT 'b'::t052_mood $$;")]),
    "extension": ("green", GUARD, [sql("CREATE EXTENSION IF NOT EXISTS btree_gist;")]),
    "deferred-key": ("green", GUARD, [
        sql("ALTER TABLE staff_log ADD CONSTRAINT t052_later FOREIGN KEY (account_id) REFERENCES accounts(id) DEFERRABLE INITIALLY DEFERRED;"
            " ALTER TABLE consent_era ADD COLUMN t052_a text REFERENCES call_kind_switches(kind) DEFERRABLE INITIALLY DEFERRED;"
            " UPDATE consent_era SET t052_a = 'practice';", SQL41),
        sql("ALTER TABLE consent_era DROP COLUMN t052_a; ALTER TABLE staff_log DROP CONSTRAINT t052_later;")]),
    "ordinary": ("green", GUARD, [sql(
        "CREATE INDEX t052_i ON reports (category, created_at) WHERE closed_at IS NULL;"
        " ALTER TABLE accounts ADD CONSTRAINT t052_c CHECK (lock_seq > 0) NOT VALID; ALTER TABLE accounts VALIDATE CONSTRAINT t052_c;"
        " ALTER TABLE reports ALTER COLUMN category SET DEFAULT 'other'; UPDATE erase_line SET line = line;"
        " CREATE OR REPLACE FUNCTION t052_t() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RETURN NEW; END $$;"
        " CREATE TRIGGER t052_tr BEFORE UPDATE ON accounts FOR EACH ROW EXECUTE FUNCTION t052_t();")]),
    # the guard's own parts taken out
    "no-observer": ("red", GUARD, [swap("const observed = await catalog(pool);", "const observed = first;")]),
    "observer-is-own": ("red", GUARD, [swap("const observed = await catalog(pool);", "const observed = await catalog(db);")]),
    "no-observed-test": ("red", GUARD, [swap("first.has(key) && !observed.has(key)", "first.has(key)")]),
    "no-first-read": ("red", GUARD, [swap("first.has(key) && !observed.has(key)", "!observed.has(key)")]),
    "no-relations": ("red", GUARD, [swap("c.relkind IN ('r','p','m','f','v','S','i','I')", "false")]),
    "no-schemas": ("red", GUARD, [swap("WHERE nspname <> $1\n", "WHERE nspname <> $1 AND false\n")]),
    "no-path-check": ("red", GUARD, [swap('must leave search_path set to the test schema").toBe(schema)',
                                          'must leave search_path set to the test schema").toBe(path.rows[0]?.search_path)')]),
    "kinds-only-r": ("red", GUARD, [swap("c.relkind IN ('r','p','m','f','v','S','i','I')", "c.relkind = 'r'")]),
    "no-rollback": ("red", GUARD, [swap('try { await db.query("ROLLBACK"); } finally { db.release(); }\n  }\n}\n\ndescribe',
                                        'try { await db.query("COMMIT"); } finally { db.release(); }\n  }\n}\n\ndescribe')]),
    # the three small rules
    "table-reason": ("red", GUARD, [swap("Preserve who blocked whom.", " ", MAP)]),
    "key-reason": ("red", GUARD, [swap("Blocker's shell stays.", "", MAP)]),
    "column-reason": ("red", GUARD, [swap("Request time and promised deadline.", " ", MAP)]),
    "later-step": ("red", GUARD, [swap('[["text"], "goes", "Personal message text.", "off"]',
                                       '[["text"], "emptied", "Personal message text.", "off", "final"]', MAP)]),
    "same-step": ("red", GUARD, [swap('[["text"], "goes", "Personal message text.", "off"]',
                                      '[["text"], "emptied", "Personal message text.", "off", "chat"]', MAP)]),
    "rule-table-reason-out": ("red", GUARD, [swap("expect(entry.reason.trim(),", 'expect("x",')]),
    "rule-key-reason-out": ("red", GUARD, [swap("      expect(reason.trim(), `Give foreign key", '      expect("x", `Give foreign key')]),
    "rule-column-reason-out": ("red", GUARD, [swap("      expect(reason.trim(), `Give ${table}.", '      expect("x", `Give ${table}.')]),
    "rule-order-out": ("red", GUARD, [swap("earlier >= 0 && earlier < removal", "earlier >= 0 && earlier !== removal")]),
    "rule-rename-out": ("red", GUARD, [swap("expect(actual.has(name), `Protected", "expect(true, `Protected")]),
    "renamed-note": ("red", GUARD, [
        sql("ALTER TABLE reports RENAME COLUMN note TO staff_note; ALTER TABLE reports ALTER COLUMN staff_note SET STATISTICS 100;"),
        swap('[["bio", "text", "evidence_text", "note"], "retained", "Personal text kept as report evidence or notes.", "off"]',
             '[["bio", "text", "evidence_text"], "retained", "Personal text.", "off"], [["staff_note"], "retained", "Staff wording.", ["sampled", "vocabulary"]]', MAP)]),
}


def run(tag):
    expected, files, edits = FAULTS[tag]
    clean = {path: path.read_text() for path, _, _ in edits}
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
        out = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=" + ("1" if LANE else "2"), *files], cwd=backend,
            env={**env, "YAARIAN_DB_TESTS": "1", "YAARIAN_TEST_DATABASE": "yaarian_t052s1r3o_test", "NO_COLOR": "1"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False).stdout
    finally:
        for path, text in clean.items():
            path.write_text(text)
    (scratch / f"fault-{tag}.log").write_text(out)
    tests = re.search(r"^\s*Tests\s+(.*)$", out, re.M)
    failed = bool(re.search(r"^\s*(?:Tests|Test Files)\s+.*failed", out, re.M))
    colour = "NO RUN" if not tests else "red" if failed else "green"
    mark = "as expected" if colour == expected else "*** UNEXPECTED ***"
    names = [name for name in dict.fromkeys(re.findall(r"^ FAIL  \S+ > (.*)$", out, re.M))]
    messages = list(dict.fromkeys(re.findall(r"^\s*((?:AssertionError|Error|error): .*)$", out, re.M)))
    print(f"\n{tag}: {colour} ({mark}) | {tests.group(1) if tests else '?'}", flush=True)
    for line in names[:4]:
        print("   FAIL", line[:150])
    for line in messages[:3]:
        print("   ", line[:260], flush=True)


for name in sys.argv[1:]:
    run(name)
