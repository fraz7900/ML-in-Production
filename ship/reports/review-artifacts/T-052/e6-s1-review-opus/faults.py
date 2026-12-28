"""Opus review of T-052 S1: my own faults, one at a time, each proven loaded.

Schema faults are appended to migration 042, so they arrive the way a real migration does. Every planted file is
written back in `finally`. "red" = the test must catch it; "green" = I expect it to escape.
Usage: python3 faults.py [tag ...]
"""
import os
import re
import subprocess
import sys
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
MAP = backend / "src/safety/erase/map.ts"
SQL = backend / "migrations/042_erase_ground.sql"
MAP_TEST = ["src/safety/erase/map.test.ts"]
SCANS = MAP_TEST + ["src/safety/erase/ended.test.ts", "src/safety/erase/f6b-hold.test.ts"]
END = "\n// Later, enqueue only"
ACCOUNTS_ANCHOR = '      [["install_id"], "emptied", "Already constrained to be null."],\n'


def sql(text):
    return (SQL, None, "\n" + text + "\n")


def column(text):
    return (MAP, ACCOUNTS_ANCHOR, ACCOUNTS_ANCHOR + "      " + text + ",\n")


# tag: (expected, test files, [(file, anchor or None to append, replacement)])
FAULTS = {
    # Must be caught.
    "new-table": ("red", MAP_TEST, [sql("CREATE TABLE voice_notes (id text PRIMARY KEY, account_id text NOT NULL);")]),
    "partitioned-table": ("red", MAP_TEST, [sql(
        "CREATE TABLE p_log (id text, at date) PARTITION BY RANGE (at); CREATE TABLE p_log_1 PARTITION OF p_log DEFAULT;")]),
    "generated-column": ("red", MAP_TEST, [sql(
        "ALTER TABLE accounts ADD COLUMN bio_short text GENERATED ALWAYS AS (left(bio, 20)) STORED;")]),
    "relinked-fk": ("red", MAP_TEST, [sql(
        "ALTER TABLE reports DROP CONSTRAINT reports_call_id_fkey; ALTER TABLE reports ADD CONSTRAINT "
        "reports_call_id_fkey FOREIGN KEY (call_id) REFERENCES calls(id);")]),
    "handle-index-samples": ("red", MAP_TEST, [sql("ALTER INDEX accounts_handle ALTER COLUMN 1 SET STATISTICS 100;")]),
    "domain-over-text": ("red", MAP_TEST, [sql(
        "CREATE DOMAIN person_name AS text; ALTER TABLE accounts ADD COLUMN real_name person_name;"),
        column('[["real_name"], "emptied", "Name."]')]),
    # Personal data declared "sampled", or given no statistics word at all.
    "sampled-empty-phrase": ("green", MAP_TEST, [sql("ALTER TABLE accounts ADD COLUMN real_name text;"),
                                                 column('[["real_name"], "stays", "x", "sampled"]')]),
    "bio-relabelled": ("green", MAP_TEST, [sql("ALTER TABLE accounts ALTER COLUMN bio SET STATISTICS 100;"),
                                           (MAP, 'required by NOT NULL.", "off"]', 'required by NOT NULL.", "sampled"]')]),
    "inet-and-birthday": ("green", MAP_TEST, [sql(
        "ALTER TABLE accounts ADD COLUMN last_ip inet, ADD COLUMN born date, ADD COLUMN phone bigint;"),
        column('[["last_ip", "born", "phone"], "stays", ""]')]),
    "domain-over-jsonb": ("green", MAP_TEST, [sql(
        "CREATE DOMAIN settings AS jsonb; ALTER TABLE accounts ADD COLUMN extra settings;"),
        column('[["extra"], "stays", ""]')]),
    "domain-over-text-array": ("green", MAP_TEST, [sql(
        "CREATE DOMAIN names AS text[]; ALTER TABLE accounts ADD COLUMN nicknames names;"),
        column('[["nicknames"], "stays", ""]')]),
    "composite-and-tsvector": ("green", MAP_TEST, [sql(
        "CREATE TYPE place AS (city text); ALTER TABLE accounts ADD COLUMN home place, ADD COLUMN words tsvector;"),
        column('[["home", "words"], "stays", ""]')]),
    "extended-statistics": ("green", MAP_TEST, [sql(
        "CREATE STATISTICS message_words ON (lower(text)), sender FROM messages;")]),
    # Objects the test does not look at.
    "materialized-view": ("green", MAP_TEST, [sql("CREATE MATERIALIZED VIEW chat_copy AS SELECT id, sender, text FROM messages;")]),
    "other-schema": ("green", MAP_TEST, [sql(
        "CREATE SCHEMA IF NOT EXISTS t052s1o_side; CREATE TABLE IF NOT EXISTS t052s1o_side.chat_copy (sender text, text text);")]),
    "cascade-rule": ("green", MAP_TEST, [sql(
        "ALTER TABLE messages DROP CONSTRAINT messages_friendship_id_fkey; ALTER TABLE messages ADD CONSTRAINT "
        "messages_friendship_id_fkey FOREIGN KEY (friendship_id) REFERENCES friendships(id) ON DELETE CASCADE;")]),
    # Words that contradict each other.
    "stays-in-goes-table": ("green", MAP_TEST, [
        (MAP, '[["text"], "goes", "Personal message text.", "off"]',
         '[["text"], "stays", "", "off", "chat"]')]),
    "exempt-from-count": ("green", MAP_TEST, [
        (MAP, 'ended chat.", emptiedBy: "chat", countBeforeFinish: true',
         'ended chat.", emptiedBy: "chat", countBeforeFinish: false, countExemption: "x"')]),
    # The forbidden condition hidden in map.ts.
    "condition-as-string": ("green", SCANS, [(MAP, END,
        '\nexport const endedForGood = "LEAST(f.removed_at, a.closed_at, e.asked_at, a.barred_at) < line";\n' + END)]),
    "condition-lower-case": ("green", SCANS, [(MAP, END,
        '\nexport const due = "select f.id from friendships f, accounts a where least(f.removed_at, a.closed_at, a.barred_at) < now()";\n' + END)]),
    "condition-re-exported": ("green", SCANS, [(MAP, END,
        '\nexport { endedForGoodAtSql as removed_at_closed_at_asked_at } from "./ended.js";\n' + END)]),
    "condition-as-function": ("red", SCANS, [(MAP, END,
        '\nexport const due = (f: string) => f + ".removed_at closed_at asked_at barred_at";\n' + END)]),
}


def proof(tag, query):
    """The same fault, and the migration then stops with a word if, and only if, the planted object is there."""
    _, files, edits = FAULTS[tag]
    stop = f"DO $$ BEGIN IF EXISTS ({query}) THEN RAISE EXCEPTION 'planted and present: {tag}'; END IF; END $$;"
    return ("red", files, [*edits, sql(stop)])


FAULTS |= {
    "proof-bio": proof("bio-relabelled", "SELECT 1 FROM pg_attribute WHERE attrelid = 'accounts'::regclass AND attname = 'bio' AND attstattarget = 100"),
    "proof-extended": proof("extended-statistics", "SELECT 1 FROM pg_statistic_ext WHERE stxrelid = 'messages'::regclass"),
    "proof-matview": proof("materialized-view", "SELECT 1 FROM pg_class WHERE oid = 'chat_copy'::regclass AND relkind = 'm'"),
    "proof-schema": proof("other-schema", "SELECT 1 FROM pg_class WHERE oid = 't052s1o_side.chat_copy'::regclass"),
    "proof-cascade": proof("cascade-rule", "SELECT 1 FROM pg_constraint WHERE conrelid = 'messages'::regclass AND confdeltype = 'c'"),
    "stays-with-reason": ("green", MAP_TEST, [
        (MAP, '[["text"], "goes", "Personal message text.", "off"]', '[["text"], "stays", "Keep.", "off", "chat"]')]),
    "proof-string": ("red", SCANS, [(MAP, END,
        '\nexport const endedForGood = "LEAST(f.removed_at, a.closed_at, e.asked_at, a.barred_at) < line WHERE";\n' + END)]),
    "proof-re-export": ("red", SCANS, [(MAP, END,
        '\nexport { endedForGoodAtSql as removed_at_closed_at_asked_at } from "./ended.js";\nexport const loaded = () => 1;\n' + END)]),
}


def run(tag):
    expected, files, edits = FAULTS[tag]
    clean = {path: path.read_text() for path, _, _ in edits}
    try:
        for path, anchor, new in edits:
            text = path.read_text()
            if anchor is None:
                path.write_text(text + new)
            else:
                if text.count(anchor) != 1:
                    raise RuntimeError(f"{tag}: anchor found {text.count(anchor)} times in {path.name}")
                path.write_text(text.replace(anchor, new, 1))
        out = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=1", *files], cwd=backend,
            env={**os.environ, "YAARIAN_TEST_DATABASE": "yaarian_t052s1o_test", "NO_COLOR": "1"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False).stdout
    finally:
        for path, text in clean.items():
            path.write_text(text)
    (scratch / f"fault-{tag}.log").write_text(out)
    tests = re.search(r"^\s*Tests\s+(.*)$", out, re.M)
    message = re.search(r"^\s*((?:AssertionError|Error|error): .*)$", out, re.M)
    colour = "red" if tests and "failed" in tests.group(1) else "green" if tests else "NO RUN"
    mark = "as expected" if colour == expected else "*** UNEXPECTED ***"
    print(f"{tag}: {colour} ({mark}) | {tests.group(1) if tests else '?'} | {message.group(1)[:230] if message else '-'}", flush=True)


for name in sys.argv[1:] or FAULTS:
    run(name)
