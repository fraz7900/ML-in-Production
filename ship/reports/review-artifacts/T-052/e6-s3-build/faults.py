from pathlib import Path
import subprocess

root = Path("projects/yaarian/services/backend/src")
scratch = Path("data/t052-s3")
ended = "safety/erase/ended.ts"
step = "safety/erase/request-step.ts"
mark = "safety/erase/use-mark.ts"
friends = "friends.ts"
write = """      if (ids.length) await db.query(`UPDATE accounts a SET used = ${raisedUseMarkSql}
        WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [ids]);
"""
faults = [
    ("line-without-clock", "checks both clocks at 47", [(ended, " AND ${request}.expires_at <= statement_timestamp() - interval '48 hours'", "")]),
    ("clock-without-line", "checks both clocks at 49 with line age 50", [(ended, "${requestUnknownSql(request)} AND ", "")]),
    ("delete-without-recheck", "rolls back the usage mark", [(step, "DELETE FROM friend_requests r WHERE id = $1 AND ${due}", "DELETE FROM friend_requests r WHERE id = $1")]),
    ("mark-after-delete", "preserves both usage answers for pending, held false", [(step, write, ""), (step, '      return "erased";', write + '      return "erased";')]),
    ("mark-lowered", "checks both clocks at 49 with line age 48", [
        (step, "WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [[row.sender, row.recipient]]", "WHERE id = ANY($1)`, [[row.sender, row.recipient]]"),
        (step, "WHERE id = ANY($1) AND ${useMarkNeedsRaiseSql}`, [ids]", "WHERE id = ANY($1)`, [ids]"),
        (mark, "GREATEST(${storedRank}, (${observedUseRankSql}))", "(${observedUseRankSql})"),
    ]),
    ("held-recipient-counted", "preserves both usage answers for accepted, held true", [
        ("auth/replace.ts", "r.recipient = a.id AND NOT r.held AND r.status = 'accepted'", "r.recipient = a.id AND r.status = 'accepted'"),
    ]),
    ("only-sender-raised", "preserves both usage answers for accepted, held false", [(step, "[[row.sender, row.recipient]]", "[[row.sender]]")]),
    ("list-without-cutoff", "lists and acts on pending, held false", [(friends, "(sender = $1 OR (recipient = $1 AND NOT held)) AND ${knownRequest}", "(sender = $1 OR (recipient = $1 AND NOT held))")]),
    ("second-read-without-cutoff", "answers 404 after the pair wait, row removed false", [(friends, "AND ${knownRequest} FOR UPDATE", "FOR UPDATE")]),
    ("missing-row-not-caught", "answers 404 after the pair wait, row removed true", [(friends, "if (!row || !sees(row, me))", "if (!sees(row!, me))")]),
    ("late-event-sent", "expires unknown rows silently", [(friends, "  if (!row.known) return;\n", "")]),
]

for name, test, edits in faults:
    paths = {root / path for path, _, _ in edits}
    originals = {path: path.read_text() for path in paths}
    try:
        for file, old, new in edits:
            path = root / file
            source = path.read_text()
            if source.count(old) != 1:
                raise RuntimeError(f"{name}: expected one mutation site")
            path.write_text(source.replace(old, new))
        with (scratch / f"{name}.log").open("w") as log:
            run = subprocess.run(["bash", str(scratch / "checks.sh"), "src/friend-request-end.test.ts", "-t", test],
                                 stdout=log, stderr=subprocess.STDOUT, check=False)
        result = (scratch / f"{name}.log").read_text()
        if run.returncode != 1 or "AssertionError:" not in result or " FAIL " not in result:
            raise RuntimeError(f"{name}: expected an assertion failure, got exit {run.returncode}")
        print(f"{name}: {next(line for line in result.splitlines() if 'AssertionError:' in line)}", flush=True)
    finally:
        for path, source in originals.items():
            path.write_text(source)
