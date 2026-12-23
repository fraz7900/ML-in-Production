"""One planted fault at a time in a scratch copy. Usage: python3 -I mutants.py m1|m2 (each copy runs its own half)."""
import re
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
COPY = HERE / sys.argv[1]
E, R, P, J, L = ("src/rooms/eligibility.ts", "src/rooms/routes.ts", "src/rooms/mint-precheck.ts", "src/rooms/join-check.ts", "src/logging.ts")
F = "src/profiles.ts"
KIND, SCAN, PRIV = "src/rooms-kind.test.ts", "src/email-confirmed-at.test.ts", "src/account-created-at-privacy.test.ts"
EARLY = 'if (call.kind === "practice" && call.state !== "accepted") throw'
READ = "a.email_confirmed_at IS NOT NULL AND b.email_confirmed_at IS NOT NULL AS emails_confirmed"
ANCHOR = "  if (!friendship) return"
MAIL = '(await one(pool, `SELECT ${["email", "confirmed", "at"].join("_")} AS "x" FROM accounts WHERE id = $1`, [%s]))'
CARD = "return ProfileCard.parse(row);\n  });\n\n  app."


def card(following: str, who: str) -> tuple[str, str, str]:
    old = CARD + following
    return (F, old, old.replace("return ProfileCard.parse(row);", "return { ...ProfileCard.parse(row), ..." + MAIL % who + " };"))


FAULTS: list[tuple[str, str, list[tuple[str, str, str]]]] = [
    ("early refusal of an ended call taken out", KIND, [(P, EARLY, "if (false) throw")]),
    ("early refusal only for the caller", KIND, [(P, EARLY, EARLY.replace("if (", "if (me === call.caller && "))]),
    ("ended call: callee session called another session", KIND, [(R, 'fresh.state !== "accepted" || me !== call.callee', "me !== call.callee")]),
    ("practice: no plain-read refusal", KIND, [(P, "if (!eligibility.eligible) throw", 'if (!eligibility.eligible && call.kind === "friend") throw')]),
    ("refusal rolls back", KIND, [(E, 'new HttpError(403, "not_accepted", true, reason)', 'new HttpError(403, "not_accepted", false, reason)')]),
    ("no row counts as allowed", KIND, [(E, 'if (!row) return { eligible: false, reason: "binding_invalid" };', "if (!row) return { eligible: true };")]),
    ("missing switch row counts as on", KIND, [(E, "WHERE kind = c.kind), false)", "WHERE kind = c.kind), true)")]),
    ("join line logged before the commit", KIND, [
        (J, "      phase.observeCommit();\n      if (step?.outcome === \"denied\" && step.refusal) services.warnJoinRefused?.(step.refusal);", "      phase.observeCommit();"),
        (J, "      if (!result) throw new JoinCheckError();\n      // A room_started", "      if (!result) throw new JoinCheckError();\n      if (result.outcome === \"denied\" && result.refusal) services.warnJoinRefused?.(result.refusal);\n      // A room_started")]),
    ("sweep duplicate logged again", KIND, [(J, 'call.kind === "practice" && !duplicate ?', 'call.kind === "practice" ?')]),
    ("friend joins logged too", KIND, [(J, 'call.kind === "practice" && !duplicate ?', "!duplicate ?")]),
    ("time-up join reason lost", KIND, [(J, 'const endedHere = call.state === "accepted" && live.state === "ended";', "const endedHere = false;")]),
    ("reason dropped from the line", KIND, [(L, "clean.reason = entry.reason;", "")]),
    ("join line never written", KIND, [(J, "services.warnJoinRefused?.(step.refusal);", "{ /* none */ }")]),
    ("wrong identity removed", KIND, [(J, "media.remove(target.roomName, target.identity)", "media.remove(target.roomName, target.participantSid)")]),
    ("scan: one more single read", SCAN, [(E, ANCHOR, '  await db.query("SELECT a.id, a.email_confirmed_at IS NOT NULL FROM accounts a");\n' + ANCHOR)]),
    ("scan: the combined read twice", SCAN, [(E, ANCHOR, f'  await db.query("SELECT {READ} FROM accounts a, accounts b");\n' + ANCHOR)]),
    ("scan: the combined read in another file", SCAN, [(P, "  const accounts = await", f'  await db.query("SELECT {READ} FROM accounts a, accounts b");\n  const accounts = await')]),
    ("S4b2 control", PRIV, []),
    ("S4b2 own profile", PRIV, [card('put("/v1/me/profile"', "id")]),
    ("S4b2 profile update", PRIV, [card('get("/v1/profiles/:accountId"', "id")]),
    ("S4b2 other profile", PRIV, [card('get("/v1/discovery"', "other")]),
    ("S4b2 discovery", PRIV, [(F, "return DiscoveryPage.parse({ items, nextCursor", "return { ...DiscoveryPage.parse({ items, nextCursor"),
        (F, "items.at(-1)!.accountId) : null });", "items.at(-1)!.accountId) : null }), nextCursor: Buffer.from(JSON.stringify(" + MAIL % "items[0]!.accountId" + ")).toString(\"base64url\") };")]),
]

chosen = [f for f in FAULTS if f[0] == sys.argv[2]] if len(sys.argv) > 2 else FAULTS[int(sys.argv[1] == "m2")::2]
for name, test, edits in chosen:
    before = {COPY / file: (COPY / file).read_text() for file, _old, _new in edits}
    try:
        for file, old, new in edits:
            text = (COPY / file).read_text()
            assert text.count(old) == 1, (name, file, text.count(old))
            (COPY / file).write_text(text.replace(old, new))
        run = subprocess.run(["npx", "vitest", "run", "--maxWorkers=1", test], cwd=COPY, capture_output=True, text=True, timeout=120)
    finally:
        for path, text in before.items():
            path.write_text(text)
    out = re.sub(r"\x1b\[[0-9;]*m", "", run.stdout + run.stderr)
    failed = sorted({line.strip()[:120] for line in out.splitlines() if re.match(r"\s*×\s", line)})
    where = re.findall(r"❯ (src/\S+\.test\.ts:\d+):\d+", out)[:1]
    print("RED  " if run.returncode else "GREEN", name, "|", len(failed), failed[:1], where, flush=True)
