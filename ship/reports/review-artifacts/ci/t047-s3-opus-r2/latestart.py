"""Correct code whose executable starts 12 s late. Reuses build.py's copy function through a fresh, unfaulted copy."""
import shutil
from pathlib import Path

BASE = Path(__file__).resolve().parent
shutil.copytree(BASE / "head", BASE / "latestart", symlinks=True)
index = BASE / "latestart/services/backend/src/index.ts"
index.write_text("await new Promise((resolve) => setTimeout(resolve, 12_000)); // SLOW\n" + index.read_text())
print("ok")
