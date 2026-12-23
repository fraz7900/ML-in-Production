"""PR #188 round 2: rerun the surviving mutants against report-evidence.test.ts only. Usage: mutate3.py <backend dir>"""
import re
import subprocess
import sys
from pathlib import Path

B = Path(sys.argv[1])
ROUTE = B / "src/safety/routes.ts"
PAIR = "AND f.account_a = $3 AND f.account_b = $4"
NOW = "      const now = await dbNow(db);\n      await db.query(`\n        INSERT INTO reports"
END = "    });\n    return reply.code(204).send();\n  });\n}"
M = [
    ("second read through the pool before the INSERT (r1 survivor)", NOW,
     "      if (evidence) evidence.text = (await one<{ text: string }>(pool, \"SELECT text FROM messages WHERE id = $1\", [body.messageId]))!.text;\n" + NOW),
    ("UPDATE from messages after the INSERT (r1 survivor)", END,
     "      if (evidence) await db.query(\"UPDATE reports r SET evidence_text = m.text FROM messages m WHERE m.id = r.message_id AND r.reporter = $1\", [me]);\n" + END),
    ("only sent_at taken by a second read", NOW,
     "      if (evidence) evidence.sent_at = (await one<{ sent_at: string }>(db, \"SELECT sent_at::text AS sent_at FROM messages WHERE id = $1\", [body.messageId]))!.sent_at;\n" + NOW),
    ("message row FOR SHARE (r1 survivor)", PAIR, PAIR + " FOR SHARE OF m"),
    ("message row FOR KEY SHARE", PAIR, PAIR + " FOR KEY SHARE OF m"),
]
for name, old, new in M:
    source = ROUTE.read_text()
    if source.count(old) != 1:
        print(f"NOT APPLIED ({source.count(old)} matches): {name}", flush=True)
        continue
    try:
        ROUTE.write_text(source.replace(old, new))
        out = subprocess.run(["npx", "vitest", "run", "src/report-evidence.test.ts"], cwd=B, capture_output=True, text=True, timeout=90)
    finally:
        ROUTE.write_text(source)
    text = re.sub(r"\x1b\[[0-9;]*m", "", out.stdout + out.stderr)
    tally = re.search(r"Tests\s+(.*)", text)
    failed = sorted(set(re.findall(r"FAIL\s+(.*)", text)))
    print(f"{'KILLED  ' if out.returncode else 'SURVIVED'} {name}: {tally.group(1) if tally else 'no tally'}", flush=True)
    for line in failed:
        print(f"           {line}", flush=True)
