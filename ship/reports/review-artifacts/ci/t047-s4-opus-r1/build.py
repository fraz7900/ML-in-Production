"""Scratch copies of the backend: head, and head with old faults. Old tests (3dd5dbea) sit beside the new as old-*.test.ts.

Delays are switched on by environment variables (milliseconds):
  LATE_LOOK / LATE_REPLY  the n-th lock wait is looked at / its answer handled that much later (comma list)
  JOIN_LATE               the look of the uncertain-listing test comes that much later
  OUT_LATE                the outcome is seen that much later (budget 47, consent-era 159)
  READ_LATE               the first plain read of the barrier starts that much later (product side)
  CHECKOUT_LATE           the connection checkout of transactWithin takes that much longer (product side)
  APP_PRE / APP_POST      the child sleeps before / after it says "up"
"""
import shutil
import subprocess
from pathlib import Path

BASE = Path(__file__).resolve().parent
TOP = BASE.parents[1]
ROOT = TOP / "projects/yaarian"
SRC = "services/backend/src"
OLD = "3dd5dbea"

ERA_TIMEOUTS = "[`${remaining}ms`, `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]"
ERA_PLAIN = 'transact(pool, async (db) => Number((await lockWithin(db, deadline, "SELECT era::text FROM consent_era")).rows[0]!.era))'
ERA_START = "  const deadline = Date.now() + lockTimeoutMs;\n  try {\n"
B_STMT = "`${Math.min(remaining, caps.statementCapMs ?? remaining)}ms`"
J_LEFT = "  const left = Math.floor(deadline - joinClock.now());\n  if (left < 1) throw new JoinCheckError();\n"
J_CHECK = "    if (now >= deadline) throw new JoinCheckError();\n"

NODEPLOY = ("index.ts", "    if (process.env.DEPLOY_ENV === undefined) throw new DeployEnvRequired();\n", "")
B_NOSTMT = ("budget.ts", B_STMT, "`60000ms`")
B_SLACK500 = ("budget.ts", B_STMT, "`${remaining + 500}ms`")
B_SLACK250 = ("budget.ts", B_STMT, "`${remaining + 250}ms`")
B_COMMIT = ("budget.ts", "      if (commits) await commit();\n", "      if (commits) await commit().catch(() => undefined);\n")
E_NOMAP = ("consent/era.ts", "code === LOCK_NOT_AVAILABLE || ", "")
E_PERWAIT = [("consent/era.ts", "const remaining = Math.ceil(deadline - Date.now());", "const remaining = perWait; void deadline;"),
             ("consent/era.ts", ERA_START, "  perWait = lockTimeoutMs;\n" + ERA_START),
             ("consent/era.ts", "async function lockWithin(", "let perWait = 0;\nasync function lockWithin(")]
E_SAMELOCK = ("consent/era.ts", 'deadline, "SELECT era::text FROM consent_era"))', 'deadline, "SELECT era::text FROM consent_era FOR UPDATE"))')
E_NOSTMT = ("consent/era.ts", ERA_TIMEOUTS, "[`${remaining}ms`, `${60_000 + STATEMENT_TIMEOUT_MARGIN_MS}ms`]")
J_PERWAIT = [("rooms/join-check.ts", J_LEFT, "  const left = Number(process.env.JOIN_LEFT ?? 3000); void deadline;\n"),
             ("rooms/join-phases.ts", J_CHECK, "    void now;\n")]

COPIES = {
    "head": [],
    "f1": [NODEPLOY, B_NOSTMT, E_NOMAP, *J_PERWAIT],
    "f2": [B_SLACK500, *E_PERWAIT],
    "f3": [B_SLACK250, E_SAMELOCK],
    "f4": [B_COMMIT, E_NOSTMT],
}

SLEEP = "await new Promise(r => setTimeout(r, Number(process.env.{} ?? 0)));"
PRODUCT = [
    ("consent/era.ts", "transact(pool, async (db) => Number((await lockWithin(db, deadline, \"SELECT era::text",
     "transact(pool, async (db) => { " + SLEEP.format("READ_LATE")
     + " return Number((await lockWithin(db, deadline, \"SELECT era::text"),
    ("consent/era.ts", ".rows[0]!.era));\n}\n\nfunction runBarrier", ".rows[0]!.era); });\n}\n\nfunction runBarrier"),
    ("budget.ts", "within(pool.connect().then((granted) => {",
     "within(pool.connect().then(async (granted) => { " + SLEEP.format("CHECKOUT_LATE")),
]

APP_NEW = [('["--import", "tsx", "--import", SAY_UP, "src/index.ts"]',
            '["--import", "tsx", "--import", nap("APP_PRE"), "--import", SAY_UP, "--import", nap("APP_POST"), "src/index.ts"]'),
           ("const SAY_UP = ", "const nap = (n: string) => `data:text/javascript,await new Promise(r=>setTimeout(r,${process.env[n] ?? 0}))`;\nconst SAY_UP = ")]
APP_OLD = [('const entryArgs = ["--import", "tsx", "src/index.ts"];',
            'const nap = (n: string) => `data:text/javascript,await new Promise(r=>setTimeout(r,${process.env[n] ?? 0}))`;\n'
            'const entryArgs = ["--import", "tsx", "--import", nap("APP_PRE"), "--import", nap("APP_POST"), "src/index.ts"];')]
BUDGET = [("      return { outcome, elapsedMs: Date.now() - started };\n",
           "      " + SLEEP.format("OUT_LATE") + "\n      const elapsedMs = Date.now() - started;\n"
           "      console.log(`WAITED budget ${outcome} ${elapsedMs}`);\n      return { outcome, elapsedMs };\n")]
ERA = [("        const elapsed = Date.now() - started;\n        expect(blocked)",
        "        " + SLEEP.format("OUT_LATE") + "\n        const elapsed = Date.now() - started;\n"
        "        console.log(`WAITED elapsed ${elapsed}`);\n        expect(blocked)")]
JOIN = [
    ("      let seen = false;\n", "      let seen = false;\n      let late = Number(process.env.JOIN_LATE ?? 0);\n"),
    ("        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));\n",
     "        if (seen && late) { await new Promise(resolve => setTimeout(resolve, late)); late = 0; seen = false; continue; }\n"
     "        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));\n"),
]
HELPER_TAIL = [
    ("export async function lockWait(",
     "const late = (name: string) => (process.env[name] ?? \"\").split(\",\").map(Number);\n"
     "const lateLook = late(\"LATE_LOOK\");\nconst lateReply = late(\"LATE_REPLY\");\nexport async function lockWait("),
    ("    if (rows[0]) return rows[0].ms;\n",
     "    if (rows[0] && look) { await delay(look); look = 0; continue; }\n"
     "    if (rows[0]) { await delay(reply); console.log(`WAITED ${Math.round(rows[0].ms)} reply +${reply}`); return rows[0].ms; }\n"),
]
SHIFT = "  let look = lateLook.shift() || 0;\n  const reply = lateReply.shift() || 0;\n"
HELPER_NEW = [*HELPER_TAIL, ("  while (going()) {\n", SHIFT + "  while (going()) {\n")]
HELPER_OLD = [*HELPER_TAIL, ("  while (running(child)) {\n", SHIFT + "  while (running(child)) {\n")]

CONFIG = """import { defineConfig } from "vitest/config";
export default defineConfig({ cacheDir: "./.cache", test: { cache: false, maxWorkers: 1, fileParallelism: false } });
"""


def edited(text: str, edits: list, where: str) -> str:
    for old, new in edits:
        if text.count(old) != 1:
            raise SystemExit(f"{where}: {text.count(old)} matches for {old[:80]!r}")
        text = text.replace(old, new)
    return text


def old_file(name: str) -> str:
    return subprocess.run(["git", "-C", str(TOP), "show", f"{OLD}:projects/yaarian/{SRC}/{name}"],
                          check=True, capture_output=True, text=True).stdout


def build(name: str, faults: list) -> None:
    copy = BASE / name
    backend = copy / "services/backend"
    backend.mkdir(parents=True)
    (copy / "node_modules").symlink_to(ROOT / "node_modules")
    for file in ("package.json", "tsconfig.base.json"):
        shutil.copy(ROOT / file, copy / file)
    for entry in (ROOT / "services/backend").iterdir():
        if entry.name == "node_modules":
            (backend / "node_modules").mkdir()
            for package in entry.iterdir():
                if not package.name.startswith(".vite"):
                    (backend / "node_modules" / package.name).symlink_to(package)
        elif entry.is_dir():
            shutil.copytree(entry, backend / entry.name)
        else:
            shutil.copy(entry, backend / entry.name)
    src = copy / SRC
    for file, old, new in [*faults, *PRODUCT]:
        if name == "f3" and file == "consent/era.ts" and old.startswith(".rows[0]!.era));"):
            pass
        (src / file).write_text(edited((src / file).read_text(), [(old, new)], f"{name}/{file}"))
    plan = {"app.test.ts": (APP_NEW, APP_OLD), "budget.test.ts": (BUDGET, BUDGET), "consent-era.test.ts": (ERA, ERA),
            "join-removal.test.ts": (JOIN, JOIN), "pr139-r3-repro.test.ts": ([], []),
            "pr139-lock-wait.ts": (HELPER_NEW, HELPER_OLD)}
    for file, (new_edits, old_edits) in plan.items():
        old_text = edited(old_file(file), old_edits, f"{name}/old {file}")
        old_text = old_text.replace("./pr139-lock-wait.js", "./old-pr139-lock-wait.js")
        (src / f"old-{file}").write_text(old_text)
        (src / file).write_text(edited((src / file).read_text(), new_edits, f"{name}/{file}"))
    (backend / "vitest.config.mts").write_text(CONFIG)
    print("ok", name)


for key, value in COPIES.items():
    build(key, value)
