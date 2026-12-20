"""Mutation run for T-019 slice 1c (Opus second review). Restores webhook.ts after each mutant."""
import os
import subprocess
import sys

ROOT = sys.argv[1]
BACKEND = os.path.join(ROOT, "projects/yaarian/services/backend")
SRC = os.path.join(BACKEND, "src/rooms/webhook.ts")
ORIGINAL = open(SRC, encoding="utf-8").read()

MUTANTS = {
    "M01 skipAuth=true": ("receiver.receive(text, authorization, false,", "receiver.receive(text, authorization, true,"),
    "M02 no ON CONFLICT": (" ON CONFLICT (event_id) DO NOTHING", ""),
    "M03 conflict updates attempts": ("ON CONFLICT (event_id) DO NOTHING", "ON CONFLICT (event_id) DO UPDATE SET attempts = livekit_inbox.attempts + 1"),
    "M04 cap 64KiB-1": ("MAX_WEBHOOK_BODY_BYTES = 64 * 1024;", "MAX_WEBHOOK_BODY_BYTES = 64 * 1024 - 1;"),
    "M05 cap 64KiB+1": ("MAX_WEBHOOK_BODY_BYTES = 64 * 1024;", "MAX_WEBHOOK_BODY_BYTES = 64 * 1024 + 1;"),
    "M06 no statement timeout": ("await db.query(`SET LOCAL statement_timeout = ${INBOX_STATEMENT_TIMEOUT_MS}`);", ""),
    "M07 duplicate auth allowed": ("values.length === 1 && values[0]", "values.length >= 1 && values[0]"),
    "M08 content-encoding allowed": (' || request.headers["content-encoding"] !== undefined', ""),
    "M09 no round-trip / non-fatal": ('new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(raw);\n    return Buffer.from(text, "utf8").equals(raw) ? text : undefined;', 'new TextDecoder("utf-8").decode(raw);\n    return text;'),
    "M10 no stale count": ('logging.warnWebhook("livekit_event_stale");', ""),
    "M11 tolerance 300": ("JWT_CLOCK_TOLERANCE_SECONDS = 5;", "JWT_CLOCK_TOLERANCE_SECONDS = 300;"),
    "M12 no target cap": ("Buffer.byteLength(value) <= MAX_TARGET_BYTES", "true"),
    "M13 DB error -> 204": ("return respond(reply, 503);", "return respond(reply, 204);"),
    "M14 any charset": ("const charsetOk = params.every((param) => param === \"charset=utf-8\");", "const charsetOk = true;"),
    "M15 store all types": ('if (event.event !== "participant_joined" && event.event !== "room_started") return null;', ""),
    "M16 stale drops": ('logging.warnWebhook("livekit_event_stale");', 'logging.warnWebhook("livekit_event_stale"); return respond(reply, 204);'),
    "M17 malformed no count": ('logging.warnWebhook("livekit_event_malformed");', ""),
    "M18 no id byte cap": ("Buffer.byteLength(event.id) > MAX_EVENT_ID_BYTES", "false"),
    "M19 stale window 3600": ("STALE_PAST_SECONDS = 300;", "STALE_PAST_SECONDS = 4000;"),
    "M20 log raw error": ("    } catch {\n      // T-019.1d", "    } catch (error) {\n      app.log.warn({ error }, String(error));\n      // T-019.1d"),
}

env = dict(os.environ, YAARIAN_DB_TESTS="1")
results = []
try:
    for name, (old, new) in MUTANTS.items():
        if ORIGINAL.count(old) != 1:
            results.append((name, "NOT-APPLIED"))
            continue
        open(SRC, "w", encoding="utf-8").write(ORIGINAL.replace(old, new))
        proc = subprocess.run(["npx", "vitest", "run", "src/webhook-intake.test.ts"], cwd=BACKEND, env=env,
                              capture_output=True, text=True, timeout=240)
        failed = [line.strip() for line in proc.stdout.splitlines() if line.strip().startswith(("×", "FAIL"))]
        results.append((name, "KILLED" if proc.returncode else "SURVIVED", failed[:3]))
finally:
    open(SRC, "w", encoding="utf-8").write(ORIGINAL)

for row in results:
    print(*row, sep=" | ")
