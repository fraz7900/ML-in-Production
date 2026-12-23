"""Apply one mutant at a time, run a test file, and always put the source back."""

import subprocess
from pathlib import Path

ROOT = Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-033-200-review-opus/projects/yaarian/services/backend")
ELIGIBILITY = "src/rooms/eligibility.ts"
ROUTES = "src/rooms/routes.ts"
JOIN = "src/rooms/join-check.ts"

PRACTICE_LINE = '  if (call.kind === "practice") return practiceDecision(db, stage, call, context);\n'
UNKNOWN_LINE = "  if (call.kind !== \"friend\") return callEligibility({ kind: (call as { kind: string }).kind, stage, facts: null });\n"
EMAILS = "a.email_confirmed_at IS NOT NULL AND b.email_confirmed_at IS NOT NULL"
RESTRICTION_END = "\n      AND (restricted_until IS NULL OR restricted_until > clock_timestamp())"
EARLY = (
    'const early = (await db.query("SELECT * FROM calls WHERE id = $1", [%s])).rows[0];\n'
    '      const before = await roomDecision(db, services, "%s", { call: early, friendship: null, accounts: new Map(), now: new Date(),\n'
    "        callState: early.state, requesterIsParticipant: true, sessionAllowed: true, roomCurrent: true })"
)

MUTANTS = {
    "practice facts sent as friend facts": [
        (ELIGIBILITY, PRACTICE_LINE, ""),
        (ELIGIBILITY, UNKNOWN_LINE, ""),
    ],
    "unknown kind allowed": [(ELIGIBILITY, UNKNOWN_LINE, '  if (call.kind !== "friend") return { eligible: true };\n')],
    "one email, the caller's": [(ELIGIBILITY, EMAILS, "a.email_confirmed_at IS NOT NULL")],
    "one email, the callee's": [(ELIGIBILITY, EMAILS, "b.email_confirmed_at IS NOT NULL")],
    "restriction without its end time": [(ELIGIBILITY, RESTRICTION_END, "")],
    "binding not checked": [(ELIGIBILITY, "requestBindingValid: bound,", "requestBindingValid: bound || true,")],
    "token: facts read before the lock": [
        (ROUTES, "const { call, accounts, friendship, now } = await lockCall(db, id, me);",
         EARLY % ("id", "token") + ";\n      const { call, accounts, friendship, now } = await lockCall(db, id, me);"),
        (ROUTES, "if (!eligibility.eligible) throw roomRefusal(fresh.kind, eligibility.reason);",
         'const used = fresh.kind === "practice" ? before : eligibility;\n'
         "      if (!used.eligible) throw roomRefusal(fresh.kind, used.reason);"),
    ],
    "join: facts read before the lock": [
        (JOIN, "const parties = await one<{ caller: string; callee: string }>(db,",
         EARLY % ("locked.room_name", "join") + ";\n    (services as any).before = before;\n"
         "    const parties = await one<{ caller: string; callee: string }>(db,"),
        (JOIN, "const { eligible } = await roomDecision(",
         "const { eligible } = call.kind === \"practice\" ? (services as any).before : await roomDecision("),
    ],
}


def run(name: str, edits: list[tuple[str, str, str]]) -> None:
    originals = {path: (ROOT / path).read_text() for path, _, _ in edits}
    try:
        for path, old, new in edits:
            text = (ROOT / path).read_text()
            assert text.count(old) == 1, f"{name}: {old!r} found {text.count(old)} times"
            (ROOT / path).write_text(text.replace(old, new))
        result = subprocess.run(
            ["npx", "vitest", "run", "src/rooms-kind.test.ts", "--maxWorkers=1"],
            cwd=ROOT, capture_output=True, text=True, timeout=300,
        )
        failed = [line.strip() for line in result.stdout.splitlines() if line.strip().startswith("×")]
        summary = [line.strip() for line in result.stdout.splitlines() if line.strip().startswith("Tests ")]
        print(f"{'RED ' if result.returncode else 'SURVIVED '}{name}: {summary}")
        for line in failed[:4]:
            print(f"    {line}")
    finally:
        for path, text in originals.items():
            (ROOT / path).write_text(text)


for mutant_name, mutant_edits in MUTANTS.items():
    run(mutant_name, mutant_edits)
