# Round 2 scanner mutants (static, no database). usage: s5d2-opus-r2-rules.py <copy of the repo> <mutant number>
# One mutant per copy, so several can run in parallel.
import os
import re
import subprocess
import sys

SCANS = ["src/lock-sites", "src/pr145", "src/pr159-astra-scan", "src/pr162-astra-scan", "src/pr162-opus-2322", "src/pr162-r2-astra-ids"]
MUTANTS = [
    ("none", "", ""),
    ("2605 deliver() callbacks not followed", "reaches(segment, violatesGlobal, stripComments)", "reaches(segment, violatesGlobal)"),
    ("2601 bracket removed again", "`(?:^|[\\\\s()])UPDATE", "`(?:^|[\\\\s)])UPDATE"),
    ("2604 LOCK unanchored again", "|^LOCK\\s+", "|(?:^|[\\s)])LOCK\\s+"),
]

copy, (name, old, new) = sys.argv[1], MUTANTS[int(sys.argv[2])]
backend = f"{copy}/projects/yaarian/services/backend"
target = f"{backend}/src/lock-sites.ts"
with open(target) as handle:
    source = handle.read()
mutated = source.replace(old, new) if old else source
if old and mutated == source:
    sys.exit(f"{name}: NOT APPLIED")
try:
    with open(target, "w") as handle:
        handle.write(mutated)
    done = subprocess.run(["../../node_modules/.bin/vitest", "run", *SCANS], cwd=backend, capture_output=True, text=True, timeout=120,
                          env={**os.environ, "YAARIAN_DB_TESTS": "0", "NO_COLOR": "1"})
    out = done.stdout + done.stderr
    fails = list(dict.fromkeys(re.findall(r"^ FAIL  src/(.*)", out, re.M)))
    print(f"{name}: {' '.join(re.findall(r'^ +Tests .*', out, re.M)).strip()} {fails}")
finally:
    with open(target, "w") as handle:
        handle.write(source)
