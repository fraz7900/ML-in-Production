"""T-019 slice 1c round-2 Opus delta review (head 4ea2ba1): probes and mutants for the verification fallback.

Usage: python3 s1c-r2-opus-mutate.py <worktree root> [probes|mutants|all]
Probes are appended to webhook-intake.test.ts temporarily; mutants edit webhook.ts temporarily. Both files are restored
byte for byte after every run (finally block). Needs YAARIAN_DB_TESTS=1 and the local compose services.
"""
import os
import subprocess
import sys

ROOT = sys.argv[1]
MODE = sys.argv[2] if len(sys.argv) > 2 else "all"
BACKEND = os.path.join(ROOT, "projects/yaarian/services/backend")
SRC = os.path.join(BACKEND, "src/rooms/webhook.ts")
TEST = os.path.join(BACKEND, "src/webhook-intake.test.ts")
ORIGINAL_SRC = open(SRC, encoding="utf-8").read()
ORIGINAL_TEST = open(TEST, encoding="utf-8").read()
HERE = os.path.dirname(os.path.abspath(__file__))
PROBES = open(os.path.join(HERE, "s1c-r2-opus-probes.ts.txt"), encoding="utf-8").read()

MUTANTS = {
    "F01 isSigned ignores sha (true after verify)": (
        'return claims.sha256 === createHash("sha256").update(raw).digest("base64");', "return true;"),
    "F02 isSigned catch -> true": ("    } catch {\n      return false;\n    }\n  };", "    } catch {\n      return true;\n    }\n  };"),
    "F03 isSigned decodes without verifying": (
        "const claims = await verifier.verify(authorization, JWT_CLOCK_TOLERANCE_SECONDS);",
        'const claims = JSON.parse(Buffer.from(authorization.split(".")[1] ?? "", "base64url").toString()) as { sha256?: string };'),
    "F04 isSigned tolerance 300": ("verifier.verify(authorization, JWT_CLOCK_TOLERANCE_SECONDS)", "verifier.verify(authorization, 300)"),
    "F05 isSigned default tolerance": ("verifier.verify(authorization, JWT_CLOCK_TOLERANCE_SECONDS)", "verifier.verify(authorization)"),
    "F06 verifier wrong key": ("new TokenVerifier(config.LIVEKIT_API_KEY,", 'new TokenVerifier("other-key",'),
    "F07 fallback reverted (always 401)": (
        "if (!(await isSigned(raw, authorization))) return respond(reply, 401);", "return respond(reply, 401);"),
    "F08 fallback without count": (
        'if (!(await isSigned(raw, authorization))) return respond(reply, 401);\n      logging.warnWebhook("livekit_event_malformed");\n',
        "if (!(await isSigned(raw, authorization))) return respond(reply, 401);\n"),
    "F09 fallback acks 204": (
        'logging.warnWebhook("livekit_event_malformed");\n      return respond(reply, 400);\n    }\n    const item',
        'logging.warnWebhook("livekit_event_malformed");\n      return respond(reply, 204);\n    }\n    const item'),
    "F10 sha compared as hex": ('.digest("base64");', '.digest("hex");'),
    "F11 sha256 claim missing accepted": (
        "return claims.sha256 === createHash", "return !claims.sha256 || claims.sha256 === createHash"),
    "F12 createdAt 0 accepted": (" || createdAt === 0n) return undefined;", ") return undefined;"),
    "F13 stale future 500": ("STALE_FUTURE_SECONDS = 5n;", "STALE_FUTURE_SECONDS = 500n;"),
    "F14 stale past 700": ("STALE_PAST_SECONDS = 300n;", "STALE_PAST_SECONDS = 700n;"),
    "F15 stale past off by one (<=)": ("item.createdAt < nowSeconds - STALE_PAST_SECONDS", "item.createdAt <= nowSeconds - STALE_PAST_SECONDS"),
    "F16 content-type lines >= 1 allowed": ("if (values.length !== 1) return false;", "if (values.length < 1) return false;"),
    "F17 quoted charset not unquoted": ('param.replace(/^charset="?([^"]*)"?$/, "charset=$1")', "param"),
    "F18 content-type from parsed headers": (
        'const values = rawHeaderValues(rawHeaders, "content-type");', 'const values = [String(rawHeaders[rawHeaders.findIndex((h) => h.toLowerCase() === "content-type") + 1] ?? "")];'),
    "F19 createdAt stored truncated to number": ("item.createdAt.toString()", "Number(item.createdAt)"),
    # Round-1 fixes re-checked (F-T-019-1002, 1014, 1015).
    "G01 no statement timeout": ("await db.query(`SET LOCAL statement_timeout = ${INBOX_STATEMENT_TIMEOUT_MS}`);", ""),
    "G02 no target cap": ("Buffer.byteLength(value) <= MAX_TARGET_BYTES", "true"),
    "G03 target cap in UTF-16 units": ("Buffer.byteLength(value) <= MAX_TARGET_BYTES", "value.length <= MAX_TARGET_BYTES"),
    "G04 id cap in UTF-16 units": ("Buffer.byteLength(event.id) > MAX_EVENT_ID_BYTES", "event.id.length > MAX_EVENT_ID_BYTES"),
    "G05 body reserialized before verify": (
        "receiver.receive(text, authorization,", "receiver.receive(JSON.stringify(JSON.parse(text)), authorization,"),
    "G06 413 becomes a connection reset": (
        "    const status = (error as { statusCode?: unknown } | null)?.statusCode;\n",
        "    const status = (error as { statusCode?: unknown } | null)?.statusCode;\n    if (status === 413) { reply.raw.destroy(); return reply; }\n"),
    "G07 per-request log restored": (
        "  // No per-request records: this app logs fixed-code counts only (F-T-019-1011).\n",
        '  app.addHook("onRoute", (route) => { logging.routes.add(route.url); });\n'
        '  app.addHook("onResponse", async (request, reply) => { logging.request({ method: request.method, route: "unknown", status: reply.statusCode }); });\n'),
    # Privacy-test strength after the revised test (no line on the 401 fallback path).
    "H01 count on the 401 fallback": (
        "if (!(await isSigned(raw, authorization))) return respond(reply, 401);",
        'if (!(await isSigned(raw, authorization))) { logging.warnWebhook("livekit_event_malformed"); return respond(reply, 401); }'),
    "H02 framework warn on the 401 fallback": (
        "if (!(await isSigned(raw, authorization))) return respond(reply, 401);",
        "if (!(await isSigned(raw, authorization))) { app.log.warn({ authorization }, authorization); return respond(reply, 401); }"),
}
if len(sys.argv) > 3:
    MUTANTS = {name: change for name, change in MUTANTS.items() if name.startswith(sys.argv[3])}


def run_vitest():
    env = dict(os.environ, YAARIAN_DB_TESTS="1")
    proc = subprocess.run(["npx", "vitest", "run", "src/webhook-intake.test.ts"], cwd=BACKEND, env=env,
                          capture_output=True, text=True, timeout=300)
    failed = [line.strip() for line in proc.stdout.splitlines() if line.strip().startswith(("×", "FAIL", "✗"))]
    summary = [line.strip() for line in proc.stdout.splitlines() if "Tests" in line and ("passed" in line or "failed" in line)]
    return proc.returncode, failed, summary, proc.stdout + proc.stderr


try:
    if MODE in ("probes", "all"):
        probe_test = ORIGINAL_TEST.replace(
            'import { createHash, randomUUID } from "node:crypto";', 'import { createHash, createHmac, randomUUID } from "node:crypto";', 1)
        cut = probe_test.rstrip().rfind("});")
        probe_test = probe_test[:cut] + PROBES + "});\n"
        open(TEST, "w", encoding="utf-8").write(probe_test)
        code, failed, summary, out = run_vitest()
        open(TEST, "w", encoding="utf-8").write(ORIGINAL_TEST)
        print("PROBES exit", code, summary)
        for line in out.splitlines():
            if "PROBE" in line or "×" in line or "AssertionError" in line or "Expected" in line or "Received" in line:
                print("  ", line.strip()[:220])
    if MODE in ("mutants", "all"):
        for name, (old, new) in MUTANTS.items():
            if ORIGINAL_SRC.count(old) != 1:
                print(name, "| NOT-APPLIED", ORIGINAL_SRC.count(old))
                continue
            open(SRC, "w", encoding="utf-8").write(ORIGINAL_SRC.replace(old, new))
            code, failed, summary, _ = run_vitest()
            open(SRC, "w", encoding="utf-8").write(ORIGINAL_SRC)
            print(name, "|", "KILLED" if code else "SURVIVED", "|", summary, "|", failed[:3])
finally:
    open(SRC, "w", encoding="utf-8").write(ORIGINAL_SRC)
    open(TEST, "w", encoding="utf-8").write(ORIGINAL_TEST)
