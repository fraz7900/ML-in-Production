"""Reviewer O: which of my probes fail on the base's three source files; puts everything back."""
from pathlib import Path
import re
import subprocess

from run import YAARIAN, jest

ROOT = Path(__file__).resolve().parents[2]
APP = YAARIAN / "apps/mobile"
BASE = "28ca1819d8e30b372a4bb7fd7beb86134a39e840"
NAMES = ("src/screens/ChatScreen.tsx", "src/SignedInApp.tsx", "src/hooks/loaderStore.ts")

originals = {name: (APP / name).read_text() for name in NAMES}
try:
    for name in NAMES:
        base = subprocess.run(["git", "show", f"{BASE}:projects/yaarian/apps/mobile/{name}"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
        (APP / name).write_text(base)
    _, out = jest(["zz-older-o"])
    print("red on base:", sorted(set(re.findall(r"^  ● .* › (O\d+):", out, re.M))))
    print(re.search(r"^Tests: .*", out, re.M))
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
