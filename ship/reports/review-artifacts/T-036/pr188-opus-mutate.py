"""PR #188 mutation check: apply one change, run one test file, restore. Usage: mutate.py <backend dir>"""
import re
import subprocess
import sys
from pathlib import Path

B = Path(sys.argv[1])
ROUTE, MIG, APP = B / "src/safety/routes.ts", B / "migrations/025_report_evidence.sql", B / "src/app.ts"
PAIR = "AND f.account_a = $3 AND f.account_b = $4"
EV, EM, LS = "report-evidence", "report-evidence-migration", "lock-sites"
M = [
    ("sent_at loses microseconds (Date)", ROUTE, "m.sent_at::text AS", "m.sent_at AS", EV),
    ("sender check dropped", ROUTE, "AND m.sender = $2", "AND $2::text IS NOT NULL", EV),
    ("pair check dropped", ROUTE, PAIR, "AND $3::text IS NOT NULL AND $4::text IS NOT NULL", EV),
    ("404 dropped, report stored without evidence", ROUTE, "if (body.messageId && !evidence) throw new HttpError(404, \"not_found\");", "", EV),
    ("reporter's note stored as evidence", ROUTE, "evidence?.text, evidence?.sent_at]", "evidence && (body.text ?? evidence.text), evidence?.sent_at]", EV),
    ("evidence re-read by a second read", ROUTE, "      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports",
     "      if (evidence) evidence.text = (await one<{ text: string }>(pool, \"SELECT text FROM messages WHERE id = $1\", [body.messageId]))!.text;\n"
     "      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports", EV),
    ("text in a reply header", ROUTE, "      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports",
     "      if (evidence) reply.header(\"x-evidence\", encodeURIComponent(evidence.text));\n      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports", EV),
    ("text on the console", ROUTE, "      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports",
     "      console.log(evidence?.text);\n      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports", EV),
    ("database detail in the error reply", APP, "send({ error: code });\n  });\n\n  // The pair", "send({ error: code, detail: (error as { detail?: string }).detail });\n  });\n\n  // The pair", EV),
    ("check: half-filled row allowed", MIG, "(evidence_text IS NULL) = (evidence_sent_at IS NULL) AND ", "", EV),
    ("check: evidence without a message allowed", MIG, " AND (evidence_text IS NULL OR message_id IS NOT NULL)", "", EV),
    ("migration skips preserved reports", MIG, "= reports.message_id;", "= reports.message_id AND NOT reports.preserved;", EM),
    ("migration changes retain_until", MIG, "UPDATE reports SET ", "UPDATE reports SET retain_until = retain_until + interval '1 day', ", EM),
    ("migration loses microseconds", MIG, "= messages.sent_at", "= date_trunc('milliseconds', messages.sent_at)", EM),
    ("lock on the message row", ROUTE, PAIR, PAIR + " FOR SHARE OF m", LS),
    ("lock on the message row", ROUTE, PAIR, PAIR + " FOR SHARE OF m", "lock-sites.safety-s5a"),
]
for name, path, old, new, test in M:
    source = path.read_text()
    if source.count(old) != 1:
        print(f"NOT APPLIED ({source.count(old)} matches): {name}", flush=True)
        continue
    try:
        path.write_text(source.replace(old, new))
        out = subprocess.run(["npx", "vitest", "run", f"src/{test}.test.ts"], cwd=B, capture_output=True, text=True, timeout=90)
    finally:
        path.write_text(source)
    text = re.sub(r"\x1b\[[0-9;]*m", "", out.stdout + out.stderr)
    tally = re.search(r"Tests\s+(.*)", text)
    print(f"{'KILLED  ' if out.returncode else 'SURVIVED'} {name} [{test}]: {tally.group(1) if tally else 'no tally'}", flush=True)
