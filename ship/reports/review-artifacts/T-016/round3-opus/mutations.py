"""Guard mutations for T-016 fix pass 2 (argv: backend dir, log dir). Each edit is applied alone, the focused
tests run, and the file is restored. Output: one line per mutation with the failing test names."""
import pathlib
import re
import subprocess
import sys

backend, log_dir = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
MEDIA, ROUTES = "src/rooms/media.ts", "src/calls/routes.ts"
MUTATIONS = {
    "M1-no-sender-lock": (MEDIA, "    await client.query(`SELECT pg_advisory_lock(${SEND_LOCK})`, [callId]);\n", ""),
    "M2-reread-ignores-state": (MEDIA, "AND nonce = $2 AND state = 'sending'\",", "AND nonce = $2\","),
    "M3-no-reread-guard": (MEDIA, '    if (!live) return "refused";\n', ""),
    "M4-alert-not-once": (MEDIA, "RETURNING NOT alerted AND (attempts >= $2 OR\n      started_at", "RETURNING (attempts >= $2 OR\n      started_at"),
    "M5-no-warn-call": (ROUTES, "  if (reservation.warn) services.warnRoomCleanup();\n", ""),
    "M6-no-unlock": (MEDIA, "    await client.query(`SELECT pg_advisory_unlock(${SEND_LOCK})`, [callId])\n      .catch(", "    Promise.resolve()\n      .catch("),
    "M7-key-mismatch": (MEDIA, "hashtextextended('room_send:' || $1::text, 0)", "hashtextextended('room_sendx:' || $1::text, 0)"),
    "M8-no-attempts-threshold": (MEDIA, "RETURNING NOT alerted AND (attempts >= $2 OR\n      started_at", "RETURNING NOT alerted AND (false AND $2::int > 0 OR\n      started_at"),
    "M9-no-age-threshold": (MEDIA, "      started_at <= clock_timestamp() - $3 * interval '1 second') AS warn\n  `, [callId, config.ROOM_CLEANUP_ALERT_ATTEMPTS",
                            "      false AND $3::int > 0) AS warn\n  `, [callId, config.ROOM_CLEANUP_ALERT_ATTEMPTS"),
    "M10-no-note-call": (ROUTES, "return { call: fresh, warn: await noteUncertainProvisioning(db, services, id) };", "return { call: fresh, warn: false && await noteUncertainProvisioning(db, services, id) };"),
}
TESTS = sys.argv[3] if len(sys.argv) > 3 else "R3-P1|R3-P3|F-T-016-1[23]"
ONLY = set(sys.argv[4].split(",")) if len(sys.argv) > 4 else None
SUFFIX = "-committed" if ONLY else ""

for name, (relative, old, new) in MUTATIONS.items():
    if ONLY and name not in ONLY:
        continue
    path = backend / relative
    original = path.read_text(encoding="utf8")
    assert original.count(old) == 1, f"{name}: anchor count {original.count(old)}"
    path.write_text(original.replace(old, new), encoding="utf8")
    try:
        run = subprocess.run(["../../node_modules/.bin/vitest", "run", "src/backend.test.ts", "-t", TESTS],
                             cwd=backend, capture_output=True, text=True, timeout=600)
    finally:
        path.write_text(original, encoding="utf8")
    output = run.stdout + run.stderr
    (log_dir / f"mut-{name}{SUFFIX}.log").write_text(output, encoding="utf8")
    failed = sorted(set(re.findall(r"FAIL\s+src/backend\.test\.ts > [^>]+> ([^\n]+?)(?: \d+ms)?\n", output)))
    summary = re.findall(r"Tests\s+[^\n]+", output)
    print(name, "exit", run.returncode, summary[-1] if summary else "", "| failed:", failed or "NONE")
