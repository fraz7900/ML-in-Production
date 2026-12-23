"""Deliberate breakages of T-048 S6, each in its own copy; two at a time, one test worker each."""
import pathlib
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor

HERE = pathlib.Path(__file__).resolve().parent
VITEST = HERE.parents[1] / "projects/yaarian/node_modules/.bin/vitest"
SHOWN = "src/shown.test.ts"
LINE = "src/line-block.test.ts"
POOL = "src/app-pool.test.ts"
LINES = "src/auth/account-lines.test.ts"

# name, file, old, new, tests
MUTANTS = [
    ("list-without-rule", "src/profiles.ts", "WHERE id <> $1 AND status = 'active' AND declared_adult AND profile_set AND ${VISIBLE}",
     "WHERE id <> $1 AND status = 'active' AND declared_adult AND profile_set AND ${VISIBLE.replace(shownSql(\"$1\", \"accounts.id\"), \"true\")}", [SHOWN]),
    ("profile-without-rule", "src/profiles.ts", "WHERE id = $2 AND status = 'active' AND declared_adult AND profile_set AND ${VISIBLE}",
     "WHERE id = $2 AND status = 'active' AND declared_adult AND profile_set AND ${VISIBLE.replace(shownSql(\"$1\", \"accounts.id\"), \"true\")}", [SHOWN]),
    ("request-without-rule", "src/friends.ts", " || !await shown(db, me, body.to)", "", [SHOWN]),
    ("request-refusal-other-code", "src/friends.ts", "    await lineBlocked(db, me, body.to) || !await shown(db, me, body.to)) {",
     "    await lineBlocked(db, me, body.to)) {\n    throw new HttpError(404, \"not_found\");\n  }\n  if (!await shown(db, me, body.to)) {\n    throw new HttpError(409, \"conflict\");\n  }\n  if (false) {", [SHOWN]),
    ("run-out-counts", "src/db.ts", " AND s.expires_at > statement_timestamp())", ")", [SHOWN]),
    ("held-not-connected", "src/db.ts", 'OR ${connectedSql(viewer, other, "all")})`', 'OR ${connectedSql(viewer, other, "seen")})`', [SHOWN]),
    ("line-rule-counts-held", "src/db.ts", 'AND NOT ${connectedSql(viewer, other, "seen")})`', 'AND NOT ${connectedSql(viewer, other, "all")})`', [SHOWN, LINE]),
    ("only-sender-connected", "src/db.ts", "AND (p.sender = ${viewer} OR p.recipient = ${viewer})))`", "AND p.sender = ${viewer}))`", [SHOWN]),
    ("only-recipient-connected", "src/db.ts", "AND (p.sender = ${viewer} OR p.recipient = ${viewer})))`", "AND p.recipient = ${viewer}))`", [SHOWN]),
    ("friend-only-side-a", "src/db.ts", "AND (f.account_a = ${viewer} OR f.account_b = ${viewer}))", "AND f.account_a = ${viewer})", [SHOWN, LINE]),
    ("removed-friend-connects", "src/db.ts", "WHERE f.removed_at IS NULL AND (f.account_a", "WHERE (f.account_a", [SHOWN]),
    ("viewer-instead-of-other", "src/db.ts", "WHERE s.account_id = ${other} AND", "WHERE s.account_id = ${viewer} AND", [SHOWN]),
    ("line-block-one-direction", "src/db.ts", "JOIN blocks b ON b.blocker = old.id OR b.target = old.id", "JOIN blocks b ON b.target = old.id", [LINE]),
    ("line-block-living-too", "src/db.ts", "AND old.status = 'closed'", "", [LINE]),
    ("jit-on", "src/app.ts", 'options: "-c jit=off",', "", [POOL]),
    ("seed-fixed-token", "src/seed.ts", 'digest(randomBytes(32).toString("base64url"))', "digest(`sample${index}`)", [SHOWN]),
    ("seed-plain-token", "src/seed.ts", 'digest(randomBytes(32).toString("base64url"))', '`yr1_${randomBytes(32).toString("base64url")}`', [SHOWN]),
    ("seed-any-account", "src/seed.ts", "AND install_hash IS NULL ", "", [SHOWN]),
    ("sessions-index-column", "migrations/029_account_lines.sql", "ON sessions (account_id)", "ON sessions (token_hash)", [LINES]),
]


def run(mutant: tuple) -> str:
    name, file, old, new, tests = mutant
    copy = HERE / "mutants" / name
    if not copy.exists():
        shutil.copytree(HERE / "base", copy, ignore=shutil.ignore_patterns(".cache", "zz-*"))
    path = copy / file
    text = path.read_text()
    if text.count(old) != 1:
        return f"{name}: NOT APPLIED ({text.count(old)} places)"
    path.write_text(text.replace(old, new))
    done = subprocess.run([str(VITEST), "run", "--root", str(copy), "--maxWorkers=1", *tests],
                          capture_output=True, text=True, timeout=240)
    log = done.stdout + done.stderr
    (HERE / "mutants" / f"{name}.log").write_text(log)
    red = [line.strip()[:170] for line in log.splitlines() if line.strip().startswith("×")]
    total = [line.strip() for line in log.splitlines() if line.strip().startswith("Tests ")]
    return "\n   ".join([f"{name}: {'RED' if done.returncode else 'GREEN (survives)'} {total}", *red])


only = set(sys.argv[1:])
(HERE / "mutants").mkdir(exist_ok=True)
with ThreadPoolExecutor(2) as pool:
    for line in pool.map(run, [m for m in MUTANTS if not only or m[0] in only]):
        print(line, flush=True)
