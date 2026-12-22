"""Build scratch backend copies (one per mutant / delay variant) for the PR #168 review."""
import shutil
import subprocess
import sys
from pathlib import Path

S = Path(__file__).resolve().parent
BACK = S.parent.parent / "projects/yaarian/services/backend"
MUT = "/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-029/pr159-d222-opus-mutate.py"
CALL = "expireCall(db, services, deliver, previous, now)"
NODE = "expireCall(db, services, deliver, previous, new Date())"
SQL = 'expireCall(db, services, deliver, previous, (await one<{ at: Date }>(db, "SELECT clock_timestamp() AS at"))!.at)'
DELAY = "await new Promise((r) => setTimeout(r, 3100));"
D222, R2 = "src/pr159-d222-opus.test.ts", "src/pr159-r2-astra.test.ts"
ROUTES = "src/calls/routes.ts"


def rep(v: str, f: str, a: str, b: str) -> None:
    p = S / "services" / v / f
    s = p.read_text()
    assert s.count(a) == 1, (v, f, a, s.count(a))
    p.write_text(s.replace(a, b))


for v in ("head", "M1", "M2", "M4", "M5node", "M5sql", "M1anchor", "dpre", "dmid", "dpost", "dpostM1", "dpostM2"):
    shutil.copytree(BACK, S / "services" / v)
    for f in (S / "old").iterdir():
        shutil.copy(f, S / "services" / v / "src")
for v, m in (("M1", "M1"), ("M2", "M2"), ("M1anchor", "M1"), ("dpostM1", "M1"), ("dpostM2", "M2")):
    subprocess.run([sys.executable, "-I", MUT, str(S / "services" / v / ROUTES), m], check=True)
rep("M4", ROUTES, "WITH t AS MATERIALIZED", "WITH t AS NOT MATERIALIZED")
rep("M5node", ROUTES, CALL, NODE)
rep("M5sql", ROUTES, CALL, SQL)
# M1 plus a harmless rewording of dbNow's SQL: the clock rewrite no longer matches
rep("M1anchor", "src/db.ts", '"SELECT clock_timestamp() AS now"', "'SELECT clock_timestamp() AS \"now\"'")

for v in ("dpre",):  # F-T-029-2241 repro: 3.1 s stall between setting the ring expiry and the POST
    rep(v, D222, "      const reply = await s.send(poster", f"      {DELAY}\n      const reply = await s.send(poster")
    rep(v, R2, "      const reply = await s.send(poster", f"      {DELAY}\n      const reply = await s.send(poster")
    rep(v, "src/old-d222.test.ts", "      const reply = await s.send(poster", f"      {DELAY}\n      const reply = await s.send(poster")
    rep(v, "src/old-r2.test.ts", "      const reply = await s.send(poster", f"      {DELAY}\n      const reply = await s.send(poster")
# inside the pause, before the settings write
rep("dmid", D222, "      const interlude = async () => {\n", f"      const interlude = async () => {{\n        {DELAY}\n")
rep("dmid", R2, "then(async rows => {\n", f"then(async rows => {{\n              {DELAY}\n")
# after the pause point, before the request session continues
for v in ("dpost", "dpostM1", "dpostM2"):
    rep(v, D222, "        expired = true;\n", f"        expired = true;\n        {DELAY}\n")
    rep(v, R2, "              expired = true;\n", f"              expired = true;\n              {DELAY}\n")
