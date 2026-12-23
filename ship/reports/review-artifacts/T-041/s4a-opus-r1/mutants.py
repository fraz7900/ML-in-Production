"""Builds broken copies of the backend next to the scratch copy, each with only the tests it is run against.

Usage: python3 -I mutants.py SCRATCH_SERVICES_DIR   (holds backend/ and old.txt, the privacy test at ee4a9900)
"""
import shutil
import sys
from pathlib import Path

root = Path(sys.argv[1])
base = root / "backend"
here = Path(__file__).parent

MIG = "migrations/028_email_confirmed_at.sql"
ADD = "ADD COLUMN email_confirmed_at timestamptz"
E, P = "email-confirmed-at.test.ts", "account-created-at-privacy.test.ts"
MAP = "  return new Map(result.rows.map((row) => [row.id, row]));"
# The last account rows read, so that a leak can be planted anywhere without naming the column.
GRAB = ("src/db.ts", MAP, "  (globalThis as any).rows = result.rows;\n" + MAP)
ROWS = "(globalThis as any).rows"
LIST = "listResponse(Friendship, rows.map((row) => ({ ...row, since: row.since.toISOString() })))"
STD = "await push.standard(account, StandardPushPayload.parse(payload), signal, canSend);"
PARSED = "StandardPushPayload.parse(payload)"
V2 = "return v2 ? offerFor(facts.friendship, me, state) : state;"
WRITE = "UPDATE accounts SET interests = $2, languages = $3, profile_set = true"
PLAIN_WRITER = 'export const sql = "UPDATE accounts SET email_confirmed_at = now()";\n'
LOG = "if (Object.keys(clean).length) write(`${JSON.stringify(clean)}\\n`);"
CARD = 'return ProfileCard.parse(row);\n  });\n\n  app.get("/v1/discovery"'


def friends(extra):
    return ("src/friends.ts", f"return {LIST};", f"return {{ ...{LIST}, {extra} }};")


MUTANTS = {
    "default_now": ([E], [(MIG, ADD, ADD + " DEFAULT now()")]),
    "not_null": ([E], [(MIG, ADD, ADD + " NOT NULL")]),
    "backfill": ([E], [(MIG, ADD + ";", ADD + ";\nUPDATE accounts SET email_confirmed_at = now();")]),
    "type_text": ([E], [(MIG, ADD, "ADD COLUMN email_confirmed_at text")]),
    "writer_plain": ([E], [("src/profiles.ts", WRITE, WRITE + ", email_confirmed_at = now()")]),
    "writer_built_name": ([E, P], [("src/profiles.ts", WRITE, WRITE + ', ${["email", "confirmed", "at"].join("_")} = now()')]),
    "writer_mjs": ([E], [("src/confirm.mjs", None, PLAIN_WRITER)]),
    "writer_scripts": ([E], [("scripts/confirm.ts", None, PLAIN_WRITER)]),
    "leak_friendships": ([P], [GRAB, friends(f"x: {ROWS}")]),
    "leak_ms_unnamed": ([P], [GRAB, friends(
        f"x: {ROWS}.map((r: any) => Object.values(r).filter((v) => v instanceof Date).map(Number))")]),
    "leak_base64": ([P], [GRAB, friends(f'x: Buffer.from(JSON.stringify({ROWS})).toString("base64url")')]),
    "leak_event": ([P], [GRAB, ("src/delivery.ts", "const frame = JSON.stringify(parsed);",
                                f"const frame = JSON.stringify({{ ...parsed, x: {ROWS} }});")]),
    "leak_push": ([P], [GRAB, ("src/delivery.ts", STD, STD.replace(PARSED, f"{{ ...payload, x: {ROWS} }} as any"))]),
    "leak_log": ([P], [GRAB, ("src/logging.ts", LOG, f"write(JSON.stringify({{ ...clean, x: {ROWS} }}));")]),
    "leak_token": ([P], [("src/rooms/routes.ts", "name: accounts.get(me)!.handle,",
                          "name: accounts.get(me)!.handle, metadata: JSON.stringify(accounts.get(me)),")]),
    # Two leaks on paths the journey does not reach; the probe must go red where the journey stays green.
    "leak_v2_route": ([P, "probe"], [GRAB, ("src/consent/routes.ts", V2,
                      f"return v2 ? {{ ...offerFor(facts.friendship, me, state), x: {ROWS} }} : state;")]),
    "leak_push_accepted": ([P, "probe"], [GRAB, ("src/delivery.ts", STD, STD.replace(
        PARSED, f'(payload.kind === "friend.request.accepted" ? {{ ...payload, x: {ROWS} }} : payload) as any'))]),
    # An older rule: the creation date in another person's profile must fail the old and the new version of the test.
    "leak_created_profile": ([P, "old"], [("src/profiles.ts", CARD, CARD.replace(
        "return ProfileCard.parse(row);",
        "return { ...ProfileCard.parse(row), ...(await one(pool, \"SELECT created_at FROM accounts WHERE id = $1\", [other])) };"))]),
}

for name, (tests, edits) in MUTANTS.items():
    target = root / f"m_{name}"
    if target.exists():
        sys.exit(f"exists already: {target}")
    shutil.copytree(base, target, ignore=lambda _path, names: [n for n in names if n.endswith(".test.ts")])
    for file, old, new in edits:
        path = target / file
        if old is None:
            path.parent.mkdir(exist_ok=True)
            path.write_text(new)
            continue
        text = path.read_text()
        assert text.count(old) == 1, (name, file, text.count(old))
        path.write_text(text.replace(old, new))
    for test in tests:
        if test == "probe":
            shutil.copy(here / "s4a-uncovered-paths.probe.test.ts", target / "src/probe.test.ts")
        elif test == "old":
            shutil.copy(root / "old.txt", target / "src/old-privacy.test.ts")
        else:
            shutil.copy(base / "src" / test, target / "src" / test)
print(len(MUTANTS), "copies")
