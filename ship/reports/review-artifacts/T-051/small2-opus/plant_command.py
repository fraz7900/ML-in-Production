"""Copies of yaarian.sh and its test, each with one planted fault (F-T-051-1500). Run from the worktree root.

control       nothing planted
script-empty  the script asks only whether the commit is empty
judge-empty   the test's judge asks only whether the commit is empty
both-empty    both at once: does a row still go red, or do the two agree with each other?
"""
from pathlib import Path

root = Path(__file__).resolve().parent
app = Path("projects/yaarian")
script = (app / "infra/server/yaarian.sh").read_text()
test = (app / "scripts/server-command.test.ts").read_text()

SCRIPT_RULE = "[[ ${revision[$1]} =~ ^[0-9a-f]{7,40}$ ]] ||"
JUDGE_RULE = "const nameless = !/^[0-9a-f]{7,40}$/.test(s.images[x].commit);"
assert script.count(SCRIPT_RULE) == 1
assert test.count(JUDGE_RULE) == 1
script_empty = script.replace(SCRIPT_RULE, "[[ -n ${revision[$1]} ]] ||")
judge_empty = test.replace(JUDGE_RULE, "const nameless = !s.images[x].commit;")

VARIANTS = {
    "control": (script, test),
    "script-empty": (script_empty, test),
    "judge-empty": (script, judge_empty),
    "both-empty": (script_empty, judge_empty),
}
for name, (sh, ts) in VARIANTS.items():
    base = root / name / app
    (base / "infra/server").mkdir(parents=True, exist_ok=True)
    (base / "scripts").mkdir(parents=True, exist_ok=True)
    (base / "infra/server/yaarian.sh").write_text(sh)
    (base / "scripts/server-command.test.ts").write_text(ts)
    print(name)
