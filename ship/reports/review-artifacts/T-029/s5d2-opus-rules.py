# Mutates the scanner itself in the static scratch copy and reports which scan test files go red (no database).
import os
import re
import subprocess

BASE = os.path.dirname(os.path.abspath(__file__))
BACKEND = f"{BASE}/static/projects/yaarian/services/backend"
TARGET = f"{BACKEND}/src/lock-sites.ts"
SCANS = ["src/lock-sites", "src/pr145", "src/pr159-astra-scan", "src/pr162-astra-scan", "src/pr162-opus-2322", "src/pr162-r2-astra-ids"]
MUTANTS = {
    "none": ("", ""),
    "2563 S5d-1/S5c-1 named dropped": ("if (named || locksAccountRows(code)", "if (locksAccountRows(code)"),
    "2561 ACCOUNT_FU dropped from S0-10": ("!ordered || ACCOUNT_FU.test(text) ||", "!ordered ||"),
    "S5d-2 named dropped": ("if (named || globalSql", "if (globalSql"),
    "S5d-2 globalSql dropped": ("named || globalSql || moduleLock", "named || moduleLock"),
    "S5d-2 moduleLock dropped": ("globalSql || moduleLock ||", "globalSql ||"),
    "S5d-2 reaches dropped": (" || fileSegments.some((segment) => reaches(segment, violatesGlobal, stripComments))", ""),
    "S5d-2 not following deliver": ("reaches(segment, violatesGlobal, stripComments)", "reaches(segment, violatesGlobal)"),
    "S5d-2 own-row exempt everywhere": ("&& !isOwnRow(segment, code, lock));\n    };", "&& lock.mode !== \"NO KEY UPDATE\");\n    };"),
    "comma join dropped (2521)": ('if (token === "," && depth === 0 && !inCondition)', "if (false)"),
    "suggested fix for 2601 (allow a leading bracket)": ("(?:^|[\\s)])", "(?:^|[\\s()])"),
}
source = open(TARGET).read()
try:
    for name, (old, new) in MUTANTS.items():
        mutated = source.replace(old, new) if old else source
        mutated = mutated.replace("(?:^|[\\\\s)])", "(?:^|[\\\\s()])") if name.startswith("suggested") else mutated
        if old and mutated == source:
            print(name, "NOT APPLIED")
            continue
        open(TARGET, "w").write(mutated)
        done = subprocess.run(["../../node_modules/.bin/vitest", "run", *SCANS], cwd=BACKEND, capture_output=True, text=True,
                              timeout=120, env={**os.environ, "NO_COLOR": "1"})
        out = done.stdout + done.stderr
        files = sorted(set(re.findall(r"^ FAIL  src/(\S+)", out, re.M)))
        print(f"{name}: {' '.join(re.findall(r'^ +Tests .*', out, re.M)).strip()} {files}", flush=True)
finally:
    open(TARGET, "w").write(source)
