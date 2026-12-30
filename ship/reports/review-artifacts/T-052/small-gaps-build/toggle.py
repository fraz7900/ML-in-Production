"""Swap one test file's T-052 change out ("old") or back in ("new"). Usage: toggle.py FILE old|new (from backend)."""
import subprocess
import sys

path, which = sys.argv[1], sys.argv[2]
ref = "7b0a07660" if which == "old" else "HEAD"
text = subprocess.run(["git", "show", f"{ref}:projects/yaarian/services/backend/{path}"],
                      check=True, capture_output=True, text=True).stdout
with open(path, "w") as out:
    out.write(text)
