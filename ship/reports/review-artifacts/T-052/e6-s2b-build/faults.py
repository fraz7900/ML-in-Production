import os
import subprocess
import sys
from pathlib import Path

scratch = Path(__file__).resolve().parent
backend = scratch.parents[1] / "projects/yaarian/services/backend"
profile = "src/safety/erase/profile-step.test.ts"
clock = "LEAST(line + interval '48 hours', statement_timestamp())"
rank = "(${observedUseRankSql})"
existing = "array_position(ARRAY['no', 'answered', 'reached'], a.used)"
faults = [
    ("clock-without-line", "src/safety/erase/ended.ts", [(clock, "statement_timestamp()")],
     profile, "waits for the line", "expected true to be false"),
    ("line-without-clock", "src/safety/erase/ended.ts", [(clock, "line + interval '48 hours'")],
     profile, "waits for the database clock", "expected true to be false"),
    ("later-end", "src/safety/erase/ended.ts", [("`(LEAST(\n  ${account}.closed_at", "`(GREATEST(\n  ${account}.closed_at")],
     profile, "uses the earlier end", "expected false to be true"),
    ("usage-after-reset", "src/safety/erase/profile-step.ts",
     [(rank, '(${observedUseRankSql.replace("a.profile_set", "false")})')],
     profile, "recent count for profile seen", '"recent": 0'),
    ("replay-lowers-usage", "src/safety/erase/profile-step.ts",
     [(existing, f"CASE WHEN a.profile_erased_at IS NULL THEN {existing} ELSE 1 END"), (" AND a.profile_erased_at IS NULL", "")],
     profile, "does nothing on replay", '"used": "no"'),
    ("no-account-key", "src/safety/erase/profile-step.ts",
     [("    if (!await lockAccountForStatus(db, accountId)) return false;\n", "")],
     profile, "holds the account key", 'promise resolved "true"'),
    ("unchecked-bio", "migrations/044_profile_erasure.sql", [(" AND bio = ''", "")],
     profile, "refuses completion or nonempty fields", "bio = 'text'"),
    ("second-email-write", "src/safety/erase/profile-step.ts",
     [("}, { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS });",
       """await db.query("UPDATE accounts SET email_confirmed_at = now() WHERE id = $1", [accountId]);
  }, { statementTimeoutMs: CHAT_ERASE_BUDGET_MS, transactionTimeoutMs: CHAT_ERASE_BUDGET_MS });""")],
     "src/email-confirmed-at.test.ts", "finds no writer in the sources", '"safety/erase/profile-step.ts"'),
]

for name, filename, edits, test, case, diagnostic in faults:
    if sys.argv[1:] and name not in sys.argv[1:]:
        continue
    path = backend / filename
    original = path.read_text()
    mutated = original
    for before, after in edits:
        if mutated.count(before) != 1:
            raise RuntimeError(f"{name}: mutation anchor did not match exactly once")
        mutated = mutated.replace(before, after, 1)
    try:
        path.write_text(mutated)
        result = subprocess.run(
            ["../../node_modules/.bin/vitest", "run", "--no-fsModuleCache", "--maxWorkers=2", test, "--testNamePattern", case],
            cwd=backend, env={**os.environ, "YAARIAN_TEST_DATABASE": "yaarian_t052s2b_test"},
            stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, check=False,
        )
        (scratch / f"{name}.log").write_text(result.stdout)
        if result.returncode != 1 or diagnostic not in result.stdout or "AssertionError" not in result.stdout:
            raise RuntimeError(f"{name}: inspect {name}.log for the expected failure")
        print(f"{name}: {diagnostic}", flush=True)
    finally:
        path.write_text(original)
