"""Build scratch copies of the backend: head plus one fault each, with late looks switched on by environment variables."""
import shutil
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1] / "projects/yaarian"
SRC = "services/backend/src"

TIMEOUTS = "[`${remaining}ms`, `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]"
READ = "    const stored = await readStoredEra(pool, deadline);\n    if (configured < stored)"
LEFT = "  const left = Math.floor(deadline - joinClock.now());\n  if (left < 1) throw new JoinCheckError();\n"
CHECK = "    if (now >= deadline) throw new JoinCheckError();\n"

# The same faults as the first reviewer's mutate.py.
FAULTS = {
    "head": [],
    "nowait": [("consent/era.ts", TIMEOUTS, "[`1ms`, `${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]")],
    "perwait": [("consent/era.ts", "const remaining = Math.ceil(deadline - Date.now());",
                 "const remaining = ERA_BARRIER_LOCK_TIMEOUT_MS; void deadline;")],
    "nostmt": [("consent/era.ts", TIMEOUTS, "[`${remaining}ms`, `${60_000 + STATEMENT_TIMEOUT_MARGIN_MS}ms`]")],
    "doubled": [("consent/era.ts", READ, READ.replace("deadline)", "deadline + 0.9 * lockTimeoutMs)", 1))],
    "nobarrier": [("app.ts", "      await enforceEraBarrier(maintenancePool, config.CONSENT_ERA);\n", "")],
    "joinperwait": [("rooms/join-check.ts", LEFT, "  const left = 650; void deadline;\n"),
                    ("rooms/join-phases.ts", CHECK, "    void now;\n")],
}

# LATE_LOOK="1800,0": the n-th wait is looked at that much later. LATE_REPLY: the answer of the look is handled later.
HELPER = [
    ("export async function lockWait(",
     "const late = (name: string) => (process.env[name] ?? \"\").split(\",\").map(Number);\n"
     "const lateLook = late(\"LATE_LOOK\");\nconst lateReply = late(\"LATE_REPLY\");\n"
     "export async function lockWait("),
    ("  while (running(child)) {\n", "  let look = lateLook.shift() || 0;\n  const reply = lateReply.shift() || 0;\n"
     "  while (running(child)) {\n"),
    ("    if (rows[0]) return rows[0].ms;\n",
     "    if (rows[0] && look) { await delay(look); look = 0; continue; }\n"
     "    if (rows[0]) { await delay(reply); console.log(`WAITED ${Math.round(rows[0].ms)}`); return rows[0].ms; }\n"),
]
JOIN = [
    ("      let seen = false;\n", "      let seen = false;\n      let late = Number(process.env.JOIN_LATE ?? 0);\n"),
    ("        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));\n",
     "        if (seen && late) { await new Promise(resolve => setTimeout(resolve, late)); late = 0; seen = false; continue; }\n"
     "        if (!seen) await new Promise(resolve => setTimeout(resolve, 20));\n"),
]
POST = "postSigned((listener.server.address() as AddressInfo).port, event).finally("
# Round 3, 1141 with both waits required and the holds counted from the start of the wait, as in round 2.
TWO = [
    ("        if (index === 0) expect(waited, \"no lock wait seen on the consent_era row\").toBeDefined();\n",
     "        if (index < 2) expect(waited, `no lock wait seen on holder ${index}`).toBeDefined();\n"),
    ("await delay(3_400);", "await delay(Math.max(0, [2_600, 3_500][index]! - waited));"),
]

CONFIG = """import { defineConfig } from "vitest/config";
export default defineConfig({ cacheDir: "./.cache", test: { cache: false, maxWorkers: 1, fileParallelism: false } });
"""


def edited(text: str, edits: list, where: str) -> str:
    for old, new in edits:
        if text.count(old) != 1:
            raise SystemExit(f"{where}: {text.count(old)} matches for {old[:70]!r}")
        text = text.replace(old, new)
    return text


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
    for file, old, new in faults:
        (src / file).write_text(edited((src / file).read_text(), [(old, new)], f"{name}/{file}"))
    helper = src / "pr139-lock-wait.ts"
    helper.write_text(edited(helper.read_text(), HELPER, name))
    join = src / "join-removal.test.ts"
    text = edited(join.read_text(), JOIN, name)
    join.write_text(text)
    start = text.index("timeout with an uncertain listing")
    (src / "d-hang.test.ts").write_text(
        text[:start] + text[start:].replace(POST, "new Promise<Response>(() => undefined).finally(", 1))
    r3 = (src / "pr139-r3-repro.test.ts").read_text()
    (src / "d-two.test.ts").write_text(edited(r3, TWO, name))
    (backend / "vitest.config.mts").write_text(CONFIG)
    print("ok", name)


for key, value in FAULTS.items():
    build(key, value)
