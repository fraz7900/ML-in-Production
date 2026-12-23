"""join-removal before and after the fix pass, on correct code, with the first look 700 ms after the request."""
import subprocess
from pathlib import Path

BASE = Path(__file__).resolve().parent
ROOT = BASE.parents[1]
FILE = "projects/yaarian/services/backend/src/join-removal.test.ts"
LOOP = {"e976f289": "      while (!answered && !(await a.query(", "3dd5dbea": "      while (!seen && !answered && Date.now() < giveUp) {"}

for commit, loop in LOOP.items():
    text = subprocess.run(["git", "-C", str(ROOT), "show", f"{commit}:{FILE}"], check=True, capture_output=True, text=True).stdout
    if text.count(loop) != 1:
        raise SystemExit(f"{commit}: {text.count(loop)} matches")
    late = "      await new Promise(resolve => setTimeout(resolve, 700));\n"
    (BASE / "head/services/backend/src" / f"d-late-{commit}.test.ts").write_text(text.replace(loop, late + loop))
print("ok")
