"""d-fix: lockWait also counts the time from asking to having the answer. Written into head and f2 as separate files."""
from pathlib import Path

BASE = Path(__file__).resolve().parent
SRC = "services/backend/src"

for copy in ("head", "f2"):
    src = BASE / copy / SRC
    helper = (src / "pr139-lock-wait.ts").read_text()
    for old, new in [
        ("    const { rows } = await connection.query<", "    const asked = Date.now();\n    const { rows } = await connection.query<"),
        ("return rows[0].ms; }", "return rows[0].ms + (Date.now() - asked); }"),
    ]:
        assert helper.count(old) == 1, old
        helper = helper.replace(old, new)
    (src / "d-fix-lock-wait.ts").write_text(helper)
    test = (src / "consent-era.test.ts").read_text()
    assert test.count("./pr139-lock-wait.js") == 1
    (src / "d-fix-era.test.ts").write_text(test.replace("./pr139-lock-wait.js", "./d-fix-lock-wait.js"))
print("ok")
