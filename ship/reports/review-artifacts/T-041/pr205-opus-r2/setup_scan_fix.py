"""Make a scratch copy with the proposed change to S0-12b, to check that it closes both scan findings."""
import pathlib
import shutil

ROOT = pathlib.Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-039-202-review-opus/data")
target = ROOT / "s205b/services/m-scan-fix"
if not target.exists():
    shutil.copytree(ROOT / "s205b/services/m-clean", target)
shutil.copy(ROOT / "pr205-opus-r2/scan.test.ts", target / "src/scan.test.ts")
scan = target / "src/lock-sites.ts"
text = scan.read_text()
CHANGES = [
    (r"const setPart = norm.split(/\bWHERE\b/i)[0]!.split(/\bRETURNING\b/i)[0]!;",
     r"const update = norm.slice(Math.max(0, norm.search(UPDATE_CALLS_SET)));" "\n"
     r"        const setPart = update.split(/\bWHERE\b/i)[0]!.split(/\bRETURNING\b/i)[0]!;"),
    (r"/\bstate\s*=/i.test(setPart)", r"/(?:\bSET|,)\s*state\s*=/i.test(setPart)"),
    ("!hasStatePredicate(norm)", "!hasStatePredicate(update)"),
]
for old, new in CHANGES:
    if new in text:
        continue
    if text.count(old) != 1:
        raise SystemExit(f"{text.count(old)} matches: {old}")
    text = text.replace(old, new)
scan.write_text(text)
print("ready")
