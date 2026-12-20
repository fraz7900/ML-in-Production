"""T-019 slice 1b round-2 Opus delta review: mutation runner for calls/routes.ts.

Usage (from projects/yaarian/services/backend, YAARIAN_DB_TESTS=1, local stack up):
    python3 -I <this file> [mutation ids...]
Runs the T-019 tests (vitest -t "T-019") against the e6ea6d3 routes.ts, the head, and each mutant.
Each mutant is one exact string replacement (must match exactly once). routes.ts is restored with
`git checkout -- src/calls/routes.ts` after every run; the script refuses to start if it is dirty.
"""
import re
import subprocess
import sys

FILE = "src/calls/routes.ts"
OLD_REV = "e6ea6d3"
CHECK = '  const failed = Object.hasOwn(sent, "error");\n'
STATE_GUARD = (
    '  if (call.state !== "accepted") {\n'
    '    await db.query("UPDATE room_cleanup SET retry_at = clock_timestamp() WHERE call_id = $1", [call.id]);\n'
    "    await queueRoomCleanup(db, deliver, services, call.id);\n"
    "    return call;\n"
    "  }\n"
)
PREPARE_FENCE = (
    "    if (await roomCleanupPending(db, id)) {\n"
    "      await db.query(\"UPDATE calls SET room_retry_at = clock_timestamp() + interval '2 seconds' WHERE id = $1\", [id]);\n"
    "      return { call: fresh };\n"
    "    }\n"
)

MUTATIONS = {
    # the round-1 truthiness check
    "R1-truthy-error": [(CHECK, "  const failed = Boolean(sent.error);\n")],
    # presence tested as "not undefined" (still wrong for a rejection with undefined)
    "R2-error-not-undefined": [(CHECK, "  const failed = sent.error !== undefined;\n")],
    # presence via the in operator (expected equivalent: must survive)
    "R3-in-operator-equivalent": [(CHECK, '  const failed = "error" in sent;\n')],
    # an uncertain failure is not labelled ambiguous
    "R4-no-ambiguous-mark": [("    await markProvisioningAmbiguous(services, call.id, attempt.nonce);\n", "")],
    # every failure treated as "not sent" (settles created=false, deletes the record)
    "R5-failure-as-not-sent": [
        ("  if (failed && !(sent.error instanceof RoomCreateNotSent)) {\n", "  if (failed && false) {\n")],
    # the deadline guard in settle removed
    "R6-no-deadline-guard": [
        ("  const fresh = await expireCall(db, services, deliver, call, await dbNow(db));\n", "  const fresh = call;\n")],
    # both accepted-state guards removed
    "R7-no-state-guards": [
        (STATE_GUARD, ""),
        ('  if (fresh.state !== "accepted" || !created) return fresh;\n', "  if (!created) return fresh;\n")],
    # only the second state guard removed
    "R8-no-fresh-state-guard": [
        ('  if (fresh.state !== "accepted" || !created) return fresh;\n', "  if (!created) return fresh;\n")],
    # only the first state guard removed (masked by expireCall + the second guard for settle; expected survivor)
    "R9-no-first-state-guard": [(STATE_GUARD, "")],
    # round-1 M9: fence without the 2 s backoff
    "M9-fence-no-backoff": [(PREPARE_FENCE, "    if (await roomCleanupPending(db, id)) {\n      return { call: fresh };\n    }\n")],
    # round-1 M10: fence only for due rows
    "M10-fence-only-due": [(
        '"SELECT 1 FROM room_cleanup WHERE call_id = $1", [callId]',
        '"SELECT 1 FROM room_cleanup WHERE call_id = $1 AND retry_at <= clock_timestamp()", [callId]')],
}

RESULT = re.compile(r"^\s+(✓|×)|Tests +[0-9]")


def run(label: str) -> None:
    proc = subprocess.run(["npx", "vitest", "run", "src/backend.test.ts", "-t", "T-019"],
                          capture_output=True, text=True, check=False)
    print(f"=== {label}", flush=True)
    for line in (proc.stdout + proc.stderr).splitlines():
        if RESULT.search(line):
            print(re.sub(r" [0-9]+ms$", "", line), flush=True)
    subprocess.run(["git", "checkout", "-q", "--", FILE], check=True)


def mutate(name: str) -> bool:
    with open(FILE, encoding="utf-8") as handle:
        text = handle.read()
    for old, new in MUTATIONS[name]:
        if text.count(old) != 1:
            print(f"=== {name}: pattern matched {text.count(old)} times, skipped", flush=True)
            return False
        text = text.replace(old, new, 1)
    with open(FILE, "w", encoding="utf-8") as handle:
        handle.write(text)
    return True


def main() -> None:
    if subprocess.run(["git", "diff", "--quiet", "--", FILE], check=False).returncode != 0:
        sys.exit("routes.ts dirty, abort")
    old = subprocess.run(["git", "show", f"{OLD_REV}:projects/yaarian/services/backend/{FILE}"],
                         capture_output=True, text=True, check=True).stdout
    with open(FILE, "w", encoding="utf-8") as handle:
        handle.write(old)
    run(f"BASE {OLD_REV} routes.ts (round-1 head; tests at 01434f1)")
    run("HEAD 01434f1 (no mutation)")
    for name in sys.argv[1:] or list(MUTATIONS):
        if mutate(name):
            run(name)
    clean = subprocess.run(["git", "diff", "--quiet", "--", FILE], check=False).returncode == 0
    print("routes.ts restored" if clean else "routes.ts NOT restored", flush=True)


if __name__ == "__main__":
    main()
