"""Put one fault or delay into each scratch copy. Every replacement must match exactly once."""
from pathlib import Path

BASE = Path(__file__).resolve().parent
SRC = "services/backend/src"

RESTORE = ("  await db.query(\"SELECT set_config('statement_timeout', $1, true)\", "
           "[`${ERA_BARRIER_STATEMENT_TIMEOUT_MS}ms`]);\n")
TIMEOUTS = "[`${remaining}ms`, `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]"
READ = "    const stored = await readStoredEra(pool, deadline);\n    if (configured < stored)"
PLAIN = 'transact(pool, async (db) => Number((await lockWithin(db, deadline, "SELECT era::text FROM consent_era")).rows[0]!.era))'
LEFT = "  const left = Math.floor(deadline - joinClock.now());\n  if (left < 1) throw new JoinCheckError();\n"
CHECK = "    if (now >= deadline) throw new JoinCheckError();\n"

FAULTS = {
    # Every lock wait gives up at once instead of waiting inside the budget.
    "nowait": [("consent/era.ts", TIMEOUTS, "[`1ms`, `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]")],
    # F-T-030-1141 (round 2): each wait gets the whole budget.
    "perwait": [("consent/era.ts", "const remaining = Math.ceil(deadline - Date.now());",
                 "const remaining = ERA_BARRIER_LOCK_TIMEOUT_MS; void deadline;")],
    # F-T-030-1161: the same-era read takes a row lock.
    "samelock": [("consent/era.ts", PLAIN, PLAIN.replace("FROM consent_era\"", "FROM consent_era FOR UPDATE\""))],
    # F-T-030-1141 (round 3): no statement timeout over the re-armed lock timeout.
    "nostmt": [("consent/era.ts", TIMEOUTS, "[`${remaining}ms`, `${60_000 + STATEMENT_TIMEOUT_MARGIN_MS}ms`]")],
    "norestore": [("consent/era.ts", RESTORE, "")],
    # F-T-030-1401 and 1421: the plain read is outside the budget and the error mapping.
    "outside": [("consent/era.ts", "  const deadline = Date.now() + lockTimeoutMs;\n  try {\n",
                 "  const deadline = Date.now() + lockTimeoutMs;\n"
                 "  const stored = Number((await pool.query(\"SELECT era::text FROM consent_era\")).rows[0]!.era);\n  try {\n"),
                ("consent/era.ts", READ, "    if (configured < stored)")],
    # The plain read alone gets 1.9 budgets.
    "doubled": [("consent/era.ts", READ, READ.replace("deadline)", "deadline + 0.9 * lockTimeoutMs)", 1))],
    "nobarrier": [("app.ts", "      await enforceEraBarrier(maintenancePool, config.CONSENT_ERA);\n", "")],
    "joinperwait": [("rooms/join-check.ts", LEFT, "  const left = 650; void deadline;\n"),
                    ("rooms/join-phases.ts", CHECK, "    void now;\n")],
    "joinnogate": [("rooms/join-phases.ts", CHECK, "    void now;\n")],
}

CONFIG = """import { defineConfig } from "vitest/config";
export default defineConfig({ cacheDir: "./.cache", test: { cache: false, maxWorkers: 1, fileParallelism: false } });
"""


def replace_once(path: Path, old: str, new: str) -> None:
    text = path.read_text()
    if text.count(old) != 1:
        raise SystemExit(f"{path}: {text.count(old)} matches for {old[:60]!r}")
    path.write_text(text.replace(old, new))


for name, edits in FAULTS.items():
    for file, old, new in edits:
        replace_once(BASE / name / SRC / file, old, new)
    print("ok", name)
for name in ["head", *FAULTS]:
    (BASE / name / "services/backend/vitest.config.mts").write_text(CONFIG)
