"""Puts switchable faults (F=...) and delays (D=name:ms,...; first round only unless ALL=1) into the scratch copy `m`."""
from pathlib import Path

SRC = Path(__file__).resolve().parent / "m/services/backend/src"
ORIGINAL = Path(__file__).resolve().parents[2] / "projects/yaarian/services/backend/src"


def patch(name, pairs):
    text = (ORIGINAL / name).read_text()
    for old, new in pairs:
        count = text.count(old)
        if count != 1:
            raise SystemExit(f"{name}: {count} matches for {old[:70]!r}")
        text = text.replace(old, new)
    (SRC / name).write_text(text)


HELPER = '''
export const fault = (name: string) => (process.env.F ?? "").split(",").includes(name);
export const round = { n: 0 };
export const ms = (name: string): number => {
  if (round.n > 1 && !process.env.ALL) return 0;
  const hit = (process.env.D ?? "").split(",").map((part) => part.split(":")).find(([key]) => key === name);
  return Number(hit?.[1] ?? 0);
};
export const late = async (name: string) => { const wait = ms(name); if (wait) await new Promise((resolve) => setTimeout(resolve, wait)); };
export const stand = (name: string) => { const wait = ms(name); const until = Date.now() + wait; while (wait && Date.now() < until); };
export const note = (...what: unknown[]) => { if (process.env.NOTE) process.stderr.write(`NOTE ${what.map(String).join(" ")}\\n`); };
'''
(SRC / "zz.ts").write_text(HELPER)
IMPORT = 'import * as zz from "./zz.js";\n'

patch("judged-rounds.ts", [
    ("export const ROUNDS = 3;", IMPORT + "export const ROUNDS = 3;"),
    ("    const result = await round();\n", "    zz.round.n = late.length + 1;\n    const result = await round();\n"
     "    zz.note(`round ${late.length + 1} late=${result.late}`);\n"),
])

patch("pr139-lock-wait.ts", [
    ("import type { PoolClient } from \"pg\";\n", "import type { PoolClient } from \"pg\";\n" + IMPORT),
    ("  let asked = since;\n", "  let asked = since;\n  await zz.late(\"look\");\n"),
    ("  if (waited !== undefined) await delay(Math.max(0, holdMs - waited));\n  await connection.query(\"COMMIT\");\n",
     "  if (waited !== undefined) await delay(Math.max(0, holdMs - waited));\n  await connection.query(\"COMMIT\");\n  await zz.late(\"ack\");\n"),
    ("  return { seen: waited !== undefined, began: asked - (waited ?? 0), letGo: Date.now(), gapMs };",
     "  const letGo = Date.now();\n  zz.note(`letGo ${letGo}`);\n  zz.stand(\"after\");\n  return { seen: waited !== undefined, began: asked - (waited ?? 0), letGo, gapMs };"),
    ("  const two = await holdWait(second", "  await zz.late(\"look2\");\n  const two = await holdWait(second"),
])

patch("consent/era.ts", [
    ('import { HttpError } from "../http.js";\n', 'import { HttpError } from "../http.js";\nimport { fault } from "../zz.js";\n'),
    ("  const remaining = Math.ceil(deadline - Date.now());",
     "  const remaining = fault(\"eraFresh\") ? Number(process.env.BUD ?? 5000) : Math.ceil(deadline - Date.now());"),
    ("`${remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]);", "`${fault(\"noStmt\") ? 60_000 : remaining + STATEMENT_TIMEOUT_MARGIN_MS}ms`]);"),
    ('"SELECT era::text FROM consent_era FOR UPDATE")', 'fault("eraNoRow") ? "SELECT era::text FROM consent_era" : "SELECT era::text FROM consent_era FOR UPDATE")'),
])

patch("rooms/join-check.ts", [
    ('import type { Services } from "../services.js";\n', 'import type { Services } from "../services.js";\nimport { fault } from "../zz.js";\n'),
    ("  const left = Math.floor(deadline - joinClock.now());\n", "  const left = fault(\"joinFresh\") ? 3_000 : Math.floor(deadline - joinClock.now());\n"),
    ("  phase.checkDecisionTime();\n  const { row, snapshot } = first;\n",
     "  phase.checkDecisionTime();\n  if (fault(\"joinStuck\")) await new Promise(() => undefined);\n  const { row, snapshot } = first;\n"),
])
patch("rooms/webhook.ts", [
    ('import { joinClock, waitForPhase } from "./join-phases.js";\n', 'import { joinClock, waitForPhase } from "./join-phases.js";\nimport { fault } from "../zz.js";\n'),
    ("    const raw = request.body as Buffer;\n", "    if (fault(\"noAnswer\")) await new Promise(() => undefined);\n    const raw = request.body as Buffer;\n"),
])
patch("consent/v3.ts", [
    ('import type { Services } from "../services.js";\n', 'import type { Services } from "../services.js";\nimport { fault, note } from "../zz.js";\n'),
    ("  const { receipt } = issueOffer(state, scope.account, generation, scope.era, arrivedAt);",
     "  note(`seal ${Date.now()}`);\n  const { receipt } = issueOffer(state, scope.account, generation, scope.era, fault(\"sealLate\") ? Date.now() : arrivedAt);"),
    ("  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n",
     "  if (fault(\"put500\")) throw new HttpError(500, \"internal\");\n  const { rows, scope } = await loadThenWarm(db, services, request, update.writer);\n"
     "  if (fault(\"sealAfterWait\")) request.arrivedAt = Date.now();\n"),
])
patch("budget.ts", [
    ('import { HttpError } from "./http.js";\n', 'import { HttpError } from "./http.js";\nimport { fault } from "./zz.js";\n'),
    ("`${Math.min(remaining, caps.statementCapMs ?? remaining)}ms`]);", "`${Math.min(remaining, caps.statementCapMs ?? remaining) + (fault(\"slack\") ? 250 : 0)}ms`]);"),
])
print("patched")
