"""PR #83 round-2 delta (head c7b8521): F-T-028-1401/1402 mutants.
Expects a git-archive copy of projects/yaarian under ./mut (next to this script) with node_modules linked.
Each mutant is applied alone to the scratch copy, the receipts suite runs, then the file is restored.
Usage: python3 -I s2b-opus-r2-mutate.py [NAME...]   (no name: baseline plus every mutant)"""
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent / "mut/projects/yaarian/services/backend"
SUITE = "src/consent-receipts.test.ts"
BINDING = "if (account === viewer && id === friendship)"
CONFIRM_TIMEOUT = ("      await db.query(\"SET LOCAL lock_timeout = '3s'\");\n"
                   "      const friendship = await activeFriendship(db, id, me);\n      return CallConsentConfirmed")
MUTANTS = {
    "baseline": None,
    "viewer-binding": ("src/consent/receipts.ts", BINDING, "if (id === friendship)"),
    "friendship-binding": ("src/consent/receipts.ts", BINDING, "if (account === viewer)"),
    "no-binding": ("src/consent/receipts.ts", BINDING, "if (account || id)"),
    "confirm-no-lock-timeout": ("src/consent/routes.ts", CONFIRM_TIMEOUT,
                                CONFIRM_TIMEOUT.replace("      await db.query(\"SET LOCAL lock_timeout = '3s'\");\n", "")),
    "confirm-lock-timeout-10s": ("src/consent/routes.ts", CONFIRM_TIMEOUT, CONFIRM_TIMEOUT.replace("'3s'", "'10s'")),
}


def run_suite() -> str:
    result = subprocess.run(["npx", "vitest", "run", SUITE], cwd=ROOT, capture_output=True, text=True, timeout=900)
    out = result.stdout + result.stderr
    summary = [line.strip() for line in out.splitlines() if line.strip().startswith("Tests ")]
    failed = [line.strip()[:160] for line in out.splitlines() if line.strip().startswith("×")]
    verdict = "PASS" if result.returncode == 0 else "FAIL"
    return f"exit={result.returncode} {summary} {verdict}\n" + "".join(f"    {line}\n" for line in failed[:8])


def run(name: str) -> None:
    spec = MUTANTS[name]
    if spec is None:
        print(f"{name}: {run_suite()}", end="", flush=True)
        return
    rel, old, new = spec
    target = ROOT / rel
    original = target.read_text()
    if original.count(old) != 1:
        print(f"{name}: pattern count {original.count(old)}, skipped", flush=True)
        return
    target.write_text(original.replace(old, new))
    try:
        print(f"{name}: {run_suite()}", end="", flush=True)
    finally:
        target.write_text(original)


for mutant in sys.argv[1:] or MUTANTS:
    run(mutant)
