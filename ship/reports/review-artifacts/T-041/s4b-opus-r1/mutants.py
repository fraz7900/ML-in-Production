"""One mutant at a time in the scratch copy mut/ (never in the reviewed sources). Usage: python3 -I mutants.py s4b|s4b2"""
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
MUT = HERE / sys.argv[2]
E, R, P, J, H = ("src/rooms/eligibility.ts", "src/rooms/routes.ts", "src/rooms/mint-precheck.ts", "src/rooms/join-check.ts", "src/http.ts")
KIND, SCAN, PRIV, OLD = ("src/rooms-kind.test.ts", "src/email-confirmed-at.test.ts", "src/account-created-at-privacy.test.ts", "src/zz-old-privacy.test.ts")

old_test = subprocess.run(["git", "show", "c3dec9ee:projects/yaarian/services/backend/src/account-created-at-privacy.test.ts"],
                          cwd=REPO, capture_output=True, text=True, check=True).stdout
(MUT / OLD).write_text(old_test)

MAP = "  return new Map(result.rows.map((row) => [row.id, row]));"
GRAB = ("src/db.ts", MAP, "  (globalThis as any).rows = result.rows;\n" + MAP)
ROWS = "(globalThis as any).rows"
LIST = "listResponse(Friendship, rows.map((row) => ({ ...row, since: row.since.toISOString() })))"
STD = "await push.standard(account, StandardPushPayload.parse(payload), signal, canSend);"
PARSED = "StandardPushPayload.parse(payload)"
V2 = "return v2 ? offerFor(facts.friendship, me, state) : state;"
# The email time only, read without naming the column as one word (a whole row would also show created_at).
EMAIL = '(await one(pool, `SELECT ${["email", "confirmed", "at"].join("_")} AS "%s" FROM accounts WHERE id = $1`, [%s]))'
CARD = 'return ProfileCard.parse(row);\n  });\n\n  app.get("/v1/discovery"'
OWN = 'return ProfileCard.parse(row);\n  });\n\n  app.put("/v1/me/profile"'

S4B = {
    "switch row missing counts as on": ([KIND], [(E, "WHERE kind = c.kind), false)", "WHERE kind = c.kind), true)")]),
    "planned end missing counts as not passed": ([KIND], [(E, "clock_timestamp(), true) AS past_deadline", "clock_timestamp(), false) AS past_deadline")]),
    "past deadline never": ([KIND], [(E, "pastDeadline: context.precheck !== true && row.past_deadline,", "pastDeadline: false,")]),
    "no row counts as allowed": ([KIND], [(E, 'if (!row) return { eligible: false, reason: "binding_invalid" };', "if (!row) return { eligible: true };")]),
    "refusal rolls back": ([KIND], [(E, 'new HttpError(403, "not_accepted", true, reason)', 'new HttpError(403, "not_accepted", false, reason)')]),
    "practice: no plain-read refusal": ([KIND], [(P, "if (!eligibility.eligible) throw", 'if (!eligibility.eligible && call.kind === "friend") throw')]),
    "locked route: other_session code dropped": ([KIND], [(R, 'call.kind === "friend" ? undefined : "other_session"', "undefined")]),
    "locked route: session check dropped": ([KIND], [(R, 'if (fresh.state === "accepted" && !sessionAllowed) {', "if (false) {")]),
    "both session checks dropped, contract left": ([KIND], [(R, 'if (fresh.state === "accepted" && !sessionAllowed) {', "if (false) {"),
                                                             (P, 'if (call.state === "accepted" && !sessionAllowed) {', "if (false) {")]),
    "session fact always true": ([KIND], [(E, "sessionAllowed: context.sessionAllowed === true", "sessionAllowed: true")]),
    "session dropped everywhere": ([KIND], [(R, 'if (fresh.state === "accepted" && !sessionAllowed) {', "if (false) {"),
                                             (P, 'if (call.state === "accepted" && !sessionAllowed) {', "if (false) {"),
                                             (E, "sessionAllowed: context.sessionAllowed === true", "sessionAllowed: true")]),
    "join: current room not asked at all": ([KIND], [(E, "roomCurrent: context.roomCurrent === true", "roomCurrent: true"),
                                                      (J, 'live.state === "accepted" && currentGeneration;', 'live.state === "accepted";')]),
    "blocks: one direction": ([KIND], [(E, "(blocker = c.caller AND target = c.callee)\n      OR (blocker = c.callee AND target = c.caller)", "blocker = c.caller AND target = c.callee")]),
    "suspended: callee only": ([KIND], [(E, "a.status <> 'active' OR b.status <> 'active'", "b.status <> 'active'")]),
    "reason sent to the client": ([KIND], [(E, 'new HttpError(403, "not_accepted", true, reason)', "new HttpError(403, reason as CallIneligibleReason, true)")]),
    "join lets the token stage decide": ([KIND], [(J, 'roomDecision(db, services, "join"', 'roomDecision(db, services, "token"')]),
    "friend without friendship allowed": ([KIND], [(E, 'if (!friendship) return { eligible: false, reason: "not_friends" };', "if (!friendship) return { eligible: true };")]),
    "scan: a second reader in eligibility.ts": ([SCAN], [(E, "  if (!friendship) return", '  await db.query("SELECT a.id, a.email_confirmed_at IS NOT NULL AS confirmed FROM accounts a");\n  if (!friendship) return')]),
    "scan: a writer in eligibility.ts": ([SCAN], [(E, "  if (!friendship) return", '  await db.query("UPDATE accounts a SET email_confirmed_at = now() WHERE a.email_confirmed_at IS NOT NULL");\n  if (!friendship) return')]),
    "scan: another reader elsewhere": ([SCAN], [(P, "  const accounts = await readAccounts", '  await db.query("SELECT a.email_confirmed_at IS NOT NULL FROM accounts a");\n  const accounts = await readAccounts')]),
}
S4B2 = {
    "control: no change": ([PRIV, OLD], []),
    "other profile shows the email time": ([PRIV, OLD], [("src/profiles.ts", CARD, CARD.replace("return ProfileCard.parse(row);", "return { ...ProfileCard.parse(row), ..." + EMAIL % ("x", "other") + " };"))]),
    "other profile shows emailConfirmedAt": ([PRIV, OLD], [("src/profiles.ts", CARD, CARD.replace("return ProfileCard.parse(row);", "return { ...ProfileCard.parse(row), ..." + EMAIL % ("emailConfirmedAt", "other") + " };"))]),
    "own profile shows the email time": ([PRIV, OLD], [("src/profiles.ts", OWN, OWN.replace("return ProfileCard.parse(row);", "return { ...ProfileCard.parse(row), ..." + EMAIL % ("x", "id") + " };"))]),
    "discovery header shows the email time": ([PRIV, OLD], [("src/profiles.ts", "return DiscoveryPage.parse({ items, nextCursor", "return { ...DiscoveryPage.parse({ items, nextCursor"),
        ("src/profiles.ts", "items.at(-1)!.accountId) : null });", "items.at(-1)!.accountId) : null }), ..." + EMAIL % ("nextCursor", "items[0]!.accountId") + " };")]),
    "leak_v2_route": ([PRIV, OLD], [GRAB, ("src/consent/routes.ts", V2, f"return v2 ? {{ ...offerFor(facts.friendship, me, state), x: {ROWS} }} : state;")]),
    "leak_push_accepted": ([PRIV, OLD], [GRAB, ("src/delivery.ts", STD, STD.replace(PARSED, f'(payload.kind === "friend.request.accepted" ? {{ ...payload, x: {ROWS} }} : payload) as any'))]),
    "leak_ms_unnamed": ([PRIV, OLD], [GRAB, ("src/friends.ts", f"return {LIST};", f"return {{ ...{LIST}, x: {ROWS}.map((r: any) => Object.values(r).filter((v) => v instanceof Date).map(Number)) }};")]),
    "leak_base64": ([PRIV, OLD], [GRAB, ("src/friends.ts", f"return {LIST};", f'return {{ ...{LIST}, x: Buffer.from(JSON.stringify({ROWS})).toString("base64url") }};')]),
    "leak_log": ([PRIV, OLD], [GRAB, ("src/logging.ts", "if (Object.keys(clean).length) write(`${JSON.stringify(clean)}\\n`);", f"write(JSON.stringify({{ ...clean, x: {ROWS} }}));")]),
    "writer_mjs": ([SCAN], [("src/confirm.mjs", None, 'export const sql = "UPDATE accounts SET email_confirmed_at = now()";\n')]),
}

# Arguments: s4b|s4b2, the scratch copy (one process per copy), and which half (0 or 1).
for name, (tests, edits) in list({"s4b": S4B, "s4b2": S4B2}[sys.argv[1]].items())[int(sys.argv[3])::2]:
    before: dict[Path, str | None] = {}
    for file, old, new in edits:
        path = MUT / file
        before.setdefault(path, path.read_text() if path.exists() else None)
        if old is None:
            path.write_text(new)
            continue
        text = path.read_text()
        assert text.count(old) == 1, (name, file, text.count(old))
        path.write_text(text.replace(old, new))
    for test in tests:
        run = subprocess.run(["npx", "vitest", "run", "--maxWorkers=1", test], cwd=MUT, capture_output=True, text=True, timeout=120)
        out = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
        failed = sorted({line.strip()[:170] for line in out.splitlines() if re.match(r"\s*(FAIL|×)\s", line)})
        print("RED     " if run.returncode else "SURVIVED", name, "|", Path(test).name, "|", len(failed), *failed[:2], sep="  ", flush=True)
    for path, text in before.items():
        path.write_text(text if text is not None else "export {};\n")
