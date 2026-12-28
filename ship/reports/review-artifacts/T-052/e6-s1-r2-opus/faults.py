"""Opus round-2 review of T-052 S1: my own attempts, one at a time, against the guard at e85fae77.

Schema changes are appended to migration 042, so they arrive as a real migration does. Every planted file is written
back in `finally`. "red" = the guard should catch it; "green" = it should pass (harmless), or I expect it to escape.
Usage (from anywhere): python3 faults.py [tag ...]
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
GUARD = ["src/safety/erase/map.test.ts"]
SCANS = ["src/accept-marker.test.ts", "src/email-confirmed-at.test.ts"]
ACCOUNTS = '      [["install_id"], "emptied", "Already constrained to be null.", ["sampled", "empty"]],\n'
REPORTS = '      [["context", "category", "outcome"], "retained"'
END = "\n// Later, enqueue only"


def sql(text):
    return (SQL, None, "\n" + text + "\n")


def account_columns(text):
    return (MAP, ACCOUNTS, ACCOUNTS + text)


def present(tag, query):
    """Stops the migration with a word if, and only if, the planted object is there."""
    return sql(f"DO $$ BEGIN IF EXISTS ({query}) THEN RAISE EXCEPTION 'planted and present: {tag}'; END IF; END $$;")


S2_SQL = """
ALTER TABLE reports ADD COLUMN call_kind text, ADD COLUMN call_at timestamptz, ADD COLUMN call_answered boolean, ADD COLUMN call_by text;
UPDATE reports SET call_kind = c.kind, call_at = COALESCE(c.accepted_at, c.created_at), call_answered = c.accepted_at IS NOT NULL,
  call_by = c.caller FROM calls c WHERE c.id = reports.call_id;
ALTER TABLE reports ADD CONSTRAINT reports_call_facts_check CHECK (
  num_nonnulls(call_kind, call_at, call_answered, call_by) IN (0, 4)
  AND (call_kind IS NULL OR call_id IS NOT NULL) AND (call_by IS NULL OR call_by IN (reporter, target))) NOT VALID;
ALTER TABLE reports VALIDATE CONSTRAINT reports_call_facts_check;
ALTER TABLE accounts ADD COLUMN used text NOT NULL DEFAULT 'no', ADD COLUMN profile_erased_at timestamptz, ADD COLUMN erased_at timestamptz;
ALTER TABLE accounts ALTER COLUMN terms_version DROP NOT NULL;
ALTER TABLE accounts ADD CONSTRAINT accounts_used_check CHECK (used IN ('no', 'answered', 'reached')) NOT VALID;
ALTER TABLE accounts ADD CONSTRAINT accounts_terms_check CHECK (terms_version IS NOT NULL OR profile_erased_at IS NOT NULL) NOT VALID;
-- With "the profile step" done, everything that the map marks is empty. Don't move closed_at or barred_at.
ALTER TABLE accounts ADD CONSTRAINT accounts_profile_erased_check CHECK (profile_erased_at IS NULL OR (
  interests = '{}' AND languages = '{}' AND bio = '' AND quiet_hours IS NULL AND client_version IS NULL
  AND email_confirmed_at IS NULL AND terms_version IS NULL AND NOT profile_set AND call_settings_revision = 1)) NOT VALID;
ALTER TABLE accounts ADD CONSTRAINT accounts_erased_check CHECK (erased_at IS NULL OR profile_erased_at IS NOT NULL) NOT VALID;
CREATE INDEX accounts_not_erased ON accounts (LEAST(closed_at, closed_at), id) WHERE erased_at IS NULL AND status = 'closed';
""".replace("LEAST(closed_at, closed_at)", "closed_at")
S2_MAP = [
    account_columns('      [["used"], "stays", "Fixed word: was this account ever used.", ["sampled", "vocabulary"]],\n'
                    '      [["profile_erased_at", "erased_at"], "stays", "When the profile and everything else was erased."],\n'),
    (MAP, REPORTS, '      [["call_kind"], "retained", "Fixed call-kind vocabulary.", ["sampled", "vocabulary"]],\n'
                   '      [["call_at", "call_answered"], "retained", "When, and whether it was answered."],\n'
                   '      [["call_by"], "retained", "Opaque account id of the caller.", ["sampled", "opaque-id"]],\n' + REPORTS),
]
SIDE = "CREATE SCHEMA IF NOT EXISTS t052s1r2o_side;"
NOTE_OFF = '[["bio", "text", "evidence_text", "note"], "retained", "Personal text kept as report evidence or notes.", "off"]'
NOTE_RENAMED = ('[["bio", "text", "evidence_text"], "retained", "Personal text.", "off"], '
                '[["staff_note"], "retained", "Staff wording.", ["sampled", "vocabulary"]]')
RENAME = sql("ALTER TABLE reports RENAME COLUMN note TO staff_note; ALTER TABLE reports ALTER COLUMN staff_note SET STATISTICS 100;")
SELECT_INTO = sql("DROP TABLE IF EXISTS public.t052s1r2o_people; SELECT id, bio INTO public.t052s1r2o_people FROM accounts;")
SAFE_FUNCTION = sql("CREATE FUNCTION raise_used() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS "
                    "$$ BEGIN RETURN NEW; END; $$;")
BIO_OFF = 'required by NOT NULL.", "off"]'

# tag: (expected, test files, [(file, anchor or None to append, replacement)])
FAULTS = {
    # The MAJOR findings of round 1, in other forms than the builder's.
    "930-public-table": ("red", GUARD, [sql('CREATE UNLOGGED TABLE IF NOT EXISTS "public" . t052s1r2o_a AS SELECT bio FROM accounts WHERE false;')]),
    "930-schema-in-do": ("red", GUARD, [sql("DO $$ BEGIN CREATE /* x */ SCHEMA IF NOT EXISTS t052s1r2o_side; END $$;")]),
    "930-set-schema": ("red", GUARD, [sql("CREATE TABLE t052s1r2o_b (t text);\n-- it's moved\nALTER TABLE t052s1r2o_b\n  SET SCHEMA public;")]),
    "930-select-into": ("green", GUARD, [SELECT_INTO]),
    "930-select-into-proof": ("red", GUARD, [SELECT_INTO, present("into", "SELECT 1 FROM pg_class WHERE oid = 'public.t052s1r2o_people'::regclass")]),
    "931-matview-of-messages": ("red", GUARD, [sql("CREATE MATERIALIZED VIEW chat_copy AS SELECT id, text FROM messages WITH NO DATA;")]),
    "931-foreign-table": ("red", GUARD, [sql("CREATE FOREIGN DATA WRAPPER t052s1r2o_w; CREATE SERVER t052s1r2o_s FOREIGN DATA WRAPPER "
                                             "t052s1r2o_w; CREATE FOREIGN TABLE far (t text) SERVER t052s1r2o_s;")]),
    "932-ndistinct": ("red", GUARD, [sql("CREATE STATISTICS words (mcv) ON sender, text FROM messages;")]),
    "935-bio-sampled": ("red", GUARD, [sql("ALTER TABLE accounts ALTER COLUMN bio SET STATISTICS 100;"),
                                       (MAP, BIO_OFF, 'required by NOT NULL.", ["sampled", "vocabulary"]]')]),
    "935-bio-on-again": ("red", GUARD, [sql("ALTER TABLE accounts ALTER COLUMN bio SET STATISTICS -1;")]),
    "935-new-text-no-word": ("red", GUARD, [sql("ALTER TABLE accounts ADD COLUMN real_name text;"),
                                            account_columns('      [["real_name"], "emptied", "Name."],\n')]),
    "935-renamed-private": ("green", GUARD, [RENAME, (MAP, NOTE_OFF, NOTE_RENAMED)]),
    "935-renamed-proof": ("red", GUARD, [RENAME, (MAP, NOTE_OFF, NOTE_RENAMED), present("rename",
        "SELECT 1 FROM pg_attribute WHERE attrelid = 'reports'::regclass AND attname = 'staff_note' AND attstattarget = 100")]),
    # Other words of round 1.
    "933-one-argument": ("red", GUARD, [sql("DROP INDEX active_call_pair; CREATE UNIQUE INDEX active_call_pair ON calls "
        "(least(caller, id), greatest(caller, callee)) WHERE state IN ('ringing','accepted');")]),
    "937-set-null": ("red", GUARD, [sql("ALTER TABLE invitations DROP CONSTRAINT invitations_after_account_id_fkey, ADD CONSTRAINT "
        "invitations_after_account_id_fkey FOREIGN KEY (after_account_id) REFERENCES accounts(id) ON DELETE SET NULL;")]),
    "902-types": ("red", GUARD, [sql("CREATE TYPE mood AS ENUM ('a'); ALTER TABLE accounts ADD COLUMN m mood;"),
                                 account_columns('      [["m"], "stays", "Mood."],\n')]),
    "902-empty-reason": ("green", GUARD, [sql("ALTER TABLE accounts ADD COLUMN phone bigint;"),
                                          account_columns('      [["phone"], "stays", ""],\n')]),
    "904-cleared-after-the-row": ("green", GUARD, [(MAP, '[["text"], "goes", "Personal message text.", "off"]',
                                                   '[["text"], "emptied", "Personal message text.", "off", "final"]')]),
    "900-second-export": ("red", GUARD, [(MAP, END, '\nexport const line = "removed_at";\n' + END)]),
    "900-default-export": ("red", GUARD, [(MAP, END, '\nexport default eraseMap;\n' + END)]),
    # Harmless migrations: must need nothing but map entries.
    "s2-without-map": ("red", GUARD, [sql(S2_SQL)]),
    "s2-with-map": ("green", GUARD, [sql(S2_SQL), *S2_MAP]),
    "s2-proof": ("red", GUARD, [sql(S2_SQL), *S2_MAP, present("s2", "SELECT 1 FROM pg_class WHERE oid = 'accounts_not_erased'::regclass")]),
    "function-with-search-path": ("red", GUARD, [SAFE_FUNCTION]),
    "composite-type": ("red", GUARD, [sql("CREATE TYPE pair_of_ids AS (a text, b text);")]),
    "temp-table": ("green", GUARD, [sql("CREATE TEMP TABLE todo ON COMMIT DROP AS SELECT id FROM accounts;")]),
    # The exceptions: another file beside the map is still found.
    "scan-other-file": ("red", SCANS, [(backend / "src/safety/erase/ended.ts", None, "\n// accept_session_digest email_confirmed_at\n")]),
    "scan-map-imports": ("red", GUARD, [(MAP, END, '\nexport { transact } from "../../db.js";\n' + END)]),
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
        env = {key: value for key, value in os.environ.items() if key not in ("DATABASE_URL", "REDIS_URL")}
        out = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=1", *files], cwd=backend,
            env={**env, "YAARIAN_DB_TESTS": "1", "YAARIAN_TEST_DATABASE": "yaarian_t052s1r2o_test", "NO_COLOR": "1"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False).stdout
    finally:
        for path, text in clean.items():
            path.write_text(text)
    (scratch / f"fault-{tag}.log").write_text(out)
    tests = re.search(r"^\s*Tests\s+(.*)$", out, re.M)
    failed = "failed" in (tests.group(1) if tests else "") or bool(re.search(r"^\s*Test Files\s+.*failed", out, re.M))
    message = re.search(r"^\s*((?:AssertionError|Error|error): .*)$", out, re.M)
    colour = "NO RUN" if not tests else "red" if failed else "green"
    mark = "as expected" if colour == expected else "*** UNEXPECTED ***"
    print(f"{tag}: {colour} ({mark}) | {tests.group(1) if tests else '?'} | {message.group(1)[:260] if message else '-'}", flush=True)


for name in sys.argv[1:] or FAULTS:
    run(name)
