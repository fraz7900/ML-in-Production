# Round 2 database mutants. usage: s5d2-opus-r2-run.py <copy of the repo> <test file> <mutants...>
# Mutates db.ts of a scratch copy only, runs one test file per mutant (one at a time), then restores the copy.
import os
import re
import subprocess
import sys

MEM = 'await lockPairKeys(db, [a, b], "exclusive");'
X = '"SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1"'
S = X.replace("xact_lock(", "xact_lock_shared(")
FU = '"SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE"'
XASC = ('const xs = (await db.query<{ lock_seq: number }>("SELECT lock_seq FROM accounts WHERE id = ANY($1) ORDER BY lock_seq", [[a, b]])).rows;'
        ' for (const x of xs) await db.query("SELECT pg_advisory_xact_lock(0, $1)", [x.lock_seq]); ')


def each(sql):
    return f"for (const id of [a, b]) await db.query({sql}, [id]); "


M = {
    "none": ("", ""),
    "desc": ('ORDER BY lock_seq", [[...new Set(ids)]]', 'ORDER BY lock_seq DESC", [[...new Set(ids)]]'),
    "Xarg": (MEM, each(X) + MEM),
    "Xasc": (MEM, XASC + MEM),
    "Sarg": (MEM, each(S) + MEM),
    "FUarg-after": (MEM, MEM + " " + each(FU)),
    "FUarg-before": (MEM, each(FU) + MEM),
    "nokeys": (MEM, "void db; void a; void b;"),
}

copy, test, names = sys.argv[1], sys.argv[2], sys.argv[3:]
backend = f"{copy}/projects/yaarian/services/backend"
target = f"{backend}/src/db.ts"
with open(target) as handle:
    original = handle.read()
try:
    for name in names:
        old, new = M[name]
        mutated = original.replace(old, new, 1) if old else original
        if old and mutated == original:
            print(name, "NOT APPLIED")
            continue
        with open(target, "w") as handle:
            handle.write(mutated)
        done = subprocess.run(["../../node_modules/.bin/vitest", "run", f"src/{test}"], cwd=backend, capture_output=True, text=True,
                              timeout=280, env={**os.environ, "YAARIAN_DB_TESTS": "1", "NO_COLOR": "1"})
        out = done.stdout + done.stderr
        with open(f"{copy}/{test}-{name}.log", "w") as handle:
            handle.write(out)
        lines = dict.fromkeys(x.strip()[:170] for x in re.findall(r"^ FAIL .*|^\w*Error: .*|^ +❯ src/\S+", out, re.M))
        print(f"[{test}] {name}:", " ".join(re.findall(r"^\s+Tests .*", out, re.M)).strip(), "|", " ; ".join(lines)[:900], flush=True)
finally:
    with open(target, "w") as handle:
        handle.write(original)
