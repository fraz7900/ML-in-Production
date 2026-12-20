"""F-T-028-1401/1402 (PR #83 @31fdb49). Expects a git-archive copy of projects/yaarian under ./mut with node_modules linked.
Apply one named mutant to the scratch copy, run the receipts suite, restore. Usage: mutate.py NAME..."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "mut/projects/yaarian/services/backend"
MUTANTS = {
    "viewer-binding": ("src/consent/receipts.ts", "if (account === viewer && id === friendship)", "if (id === friendship)"),
    "friendship-binding": ("src/consent/receipts.ts", "if (account === viewer && id === friendship)", "if (account === viewer)"),
    "no-binding": ("src/consent/receipts.ts", "if (account === viewer && id === friendship)", "if (account || id)"),
    "echo-no-membership": ("src/consent/routes.ts",
                           "if (protocol !== EVENT_PROTOCOL) await activeFriendship(db, friendship.id, account);", ""),
    "expiry-strict": ("src/consent/confirmation.ts", "Date.now() >= offered.expiresAt", "Date.now() > offered.expiresAt"),
    "no-rotate-on-equal": ("src/consent/confirmation.ts", "consent_generation_${side} + 1",
                           "consent_generation_${side} + ${Number(!same)}"),
    "no-stamp-check": ("src/consent/routes.ts", " && current[stamp] === friendship[stamp]", ""),
    "no-stamp-bump": ("src/consent/routes.ts", "if (wasEnabled !== body.enabled) {", "if (false) {"),
    "settings-bump-noop": ("src/consent/routes.ts",
                           "WHERE id = $1 AND (receive_calls IS DISTINCT FROM $2 OR quiet_hours IS DISTINCT FROM $3::jsonb)",
                           "WHERE id = $1"),
    "confirm-no-lock-timeout": ("src/consent/routes.ts",
                                "      await db.query(\"SET LOCAL lock_timeout = '3s'\");\n      const friendship = await activeFriendship(db, id, me);\n      return CallConsentConfirmed",
                                "      const friendship = await activeFriendship(db, id, me);\n      return CallConsentConfirmed"),
}


def run(name: str) -> None:
    rel, old, new = MUTANTS[name]
    target = ROOT / rel
    original = target.read_text()
    if original.count(old) != 1:
        print(f"{name}: pattern count {original.count(old)}, skipped")
        return
    target.write_text(original.replace(old, new))
    try:
        result = subprocess.run(["npx", "vitest", "run", "src/consent-receipts.test.ts"], cwd=ROOT,
                                capture_output=True, text=True, timeout=600)
        out = result.stdout + result.stderr
        failed = [line.strip() for line in out.splitlines() if line.strip().startswith(("×", "FAIL"))]
        summary = [line.strip() for line in out.splitlines() if line.strip().startswith("Tests ")]
        print(f"{name}: exit={result.returncode} {summary} {'KILLED' if result.returncode else 'SURVIVED'}")
        for line in failed[:6]:
            print("   ", line[:200])
    finally:
        target.write_text(original)


for mutant in sys.argv[1:] or MUTANTS:
    run(mutant)
