"""Apply one textual mutation to a file, run vitest, always restore the original. Usage: mut.py FILE OLD NEW -- VITEST_ARGS..."""
import re
import subprocess
import sys

path, old, new = sys.argv[1:4]
args = sys.argv[5:]
original = open(path).read()
if original.count(old) != 1:
    sys.exit(f"PATCH_FAIL: {old!r} occurs {original.count(old)} times")
try:
    open(path, "w").write(original.replace(old, new))
    out = subprocess.run(["npx", "vitest", "run", *args], capture_output=True, text=True).stdout
finally:
    open(path, "w").write(original)
lines = [l for l in out.splitlines() if re.search(r"×|✓|AssertionError|Timeout|Tests ", l)]
print("\n".join(lines[:4]))
