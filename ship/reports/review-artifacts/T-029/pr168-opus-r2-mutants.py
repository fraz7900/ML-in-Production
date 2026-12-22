"""Scratch backend copies for the PR #168 round-2 delta review.

Run from <worktree>/data/<name>/; needs old/ with main's two tests (old-d222.test.ts, old-r2.test.ts) and
alt/ with the proposed variants (may be empty).
"""
import shutil
import subprocess
import sys
from pathlib import Path

S = Path(__file__).resolve().parent
BACK = S.parent.parent / "projects/yaarian/services/backend"
MUT = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-029/pr159-d222-opus-mutate.py"
R, D, A = "src/calls/routes.ts", "src/pr159-d222-opus.test.ts", "src/pr159-r2-astra.test.ts"
CALL = "expireCall(db, services, deliver, previous, now)"
LATE = "expireCall(db, services, deliver, previous, await dbNow(db))"
NODE = "expireCall(db, services, deliver, previous, new Date())"
DEC = "      const { now, acceptedAt, generation } = await decideRing(db, services, friendshipId, me, previous?.id);\n"
PREV = "      const previous = await one<CallRow>(db, `\n        SELECT * FROM calls WHERE state IN"
DELAY = "await new Promise((r) => setTimeout(r, 3100));"


def rep(v, f, a, b):
    p = S / "services" / v / f
    s = p.read_text()
    assert s.count(a) == 1, (v, f, a, s.count(a))
    p.write_text(s.replace(a, b))


def new(v, m=None):
    shutil.copytree(BACK, S / "services" / v, ignore=shutil.ignore_patterns("node_modules", "dist"))
    for f in (S / "old").iterdir():
        shutil.copy(f, S / "services" / v / "src")
    if m:
        subprocess.run([sys.executable, "-I", MUT, str(S / "services" / v / R), m], check=True)


# The six required mutants
new("head")
new("M1", "M1")
new("M2", "M2")
new("M4")
rep("M4", R, "WITH t AS MATERIALIZED", "WITH t AS NOT MATERIALIZED")
new("M5node")
rep("M5node", R, CALL, NODE)
new("M5sql")
rep("M5sql", R, CALL, CALL.replace(" now)", ' (await one<{ at: Date }>(db, "SELECT clock_timestamp() AS at"))!.at)'))
new("M1anchor", "M1")
rep("M1anchor", "src/db.ts", '"SELECT clock_timestamp() AS now"', "'SELECT clock_timestamp() AS \"now\"'")
# Own mutant: expiry judged in SQL against the locked row, with a later clock
new("Osql")
rep("Osql", R, CALL, CALL.replace(" now)", ' (await one<{ x: Date }>(db, "SELECT ring_expires_at AS x FROM calls WHERE id = $1 AND ring_expires_at <= clock_timestamp()", [previous.id]))?.x ?? now)'))

# Where the row comes from: *ok is a correct refactor, *bug is the same refactor plus bug 1783 (M1)
for k, c in (("ok", CALL), ("bug", LATE)):
    v = "RbyId" + k  # read once more by id, before the decision
    new(v)
    rep(v, R, PREV, PREV.replace("const previous", "const lockedPrevious"))
    rep(v, R, DEC, '      const previous = lockedPrevious && await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1", [lockedPrevious.id]);\n' + DEC)
    rep(v, R, CALL, c)
    v = "Rcopy" + k  # object copied before the decision
    new(v)
    rep(v, R, PREV, PREV.replace("const previous", "const lockedPrevious"))
    rep(v, R, DEC, "      const previous = lockedPrevious && { ...lockedPrevious };\n" + DEC)
    rep(v, R, CALL, c)
    v = "Rafter" + k  # re-read after the decision
    new(v)
    rep(v, R, CALL, c.replace("previous", '(await one<CallRow>(db, "SELECT * FROM calls WHERE id = $1", [previous.id]))!'))
    v = "Rfacts" + k  # expiry returned by the decision statement
    new(v)
    rep(v, R, 'c.accepted_at AS "prevAcceptedAt",', 'c.accepted_at AS "prevAcceptedAt", c.ring_expires_at AS "prevRingEnd",')
    rep(v, R, "return { now: facts.now, acceptedAt", "return { ringEnd: (facts as unknown as { prevRingEnd: Date }).prevRingEnd, now: facts.now, acceptedAt")
    rep(v, R, DEC, DEC.replace("generation }", "generation, ringEnd }"))
    rep(v, R, CALL, c.replace("previous", "{ ...previous, ring_expires_at: ringEnd }"))

# 3.1 s delays: before the POST, inside the pause before the settings write, after the move
MID = "settingsStatus = (await s.send(setup"
END = 'AS live FROM calls WHERE id=$1", [call])).rows[0]?.live;\n'
for v, m in (("dpre", None), ("dmid", None), ("dpost", None), ("dmidM1", "M1"), ("dpostM1", "M1")):
    new(v, m)
    for f in [D, A] + (["src/old-d222.test.ts", "src/old-r2.test.ts"] if v == "dpre" else []):
        if v == "dpre":
            rep(v, f, "const reply = await s.send(poster", f"{DELAY}\n      const reply = await s.send(poster")
        elif v.startswith("dmid"):
            rep(v, f, MID, f"{DELAY} {MID}")
        else:
            rep(v, f, END, END + DELAY + "\n")

# Node clock shifted against the database clock (test and backend share the process)
SHIFT = """const RealDate = Date;
globalThis.Date = class extends RealDate {
  constructor(...a: unknown[]) { super(...((a.length ? a : [RealDate.now() + (MS)]) as [number])); }
  static now() { return RealDate.now() + (MS); }
} as unknown as DateConstructor;
"""
for ms in (-300, -50, 50, 300):
    for m in ("", "M1", "M5node"):
        v = f"skew{ms}{m}"
        new(v, "M1" if m == "M1" else None)
        if m == "M5node":
            rep(v, R, CALL, NODE)
        for f in (D, A):
            rep(v, f, "\ndescribe.skipIf", "\n" + SHIFT.replace("MS", str(ms)) + "\ndescribe.skipIf")
