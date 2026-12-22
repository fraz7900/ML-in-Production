# usage: run.py <head|parent> <test file> <-t filter or ""> <mutants...>
# Mutates the scratch copy only, runs one named test file, then restores the scratch source.
import os
import re
import subprocess
import sys

BASE = os.path.dirname(os.path.abspath(__file__))
MEM = 'await lockPairKeys(db, [a, b], "exclusive");'
REP = 'await lockPairKeys(db, [me, target], "shared");'
XARG = '"SELECT pg_advisory_xact_lock(0, lock_seq) FROM accounts WHERE id = $1"'
FUARG = '"SELECT 1 FROM accounts WHERE id = $1 FOR UPDATE"'
LOOP = "  for (const seq of seqs) {"
P = ('  if (seqs.length === 2) await db.query(pair === "shared" ? "SELECT pg_advisory_xact_lock_shared($1, $2)"'
     ' : "SELECT pg_advisory_xact_lock($1, $2)", seqs);\n')


def swap(old, new):
    return lambda text: text.replace(old, new, 1)


def arg_loop(sql):
    return f"\n  for (const id of [a, b]) await db.query({sql}, [id]);"


def share(keys, ids):
    return (f"{keys}\n  await db.query('SELECT 1 FROM accounts WHERE id = ANY($1) "
            f"ORDER BY id COLLATE \"C\" FOR KEY SHARE', [{ids}]);")


M = {
    "none": ("db.ts", lambda text: text),
    "desc": ("db.ts", swap('ORDER BY lock_seq"', 'ORDER BY lock_seq DESC"')),
    "mem-share": ("db.ts", swap(MEM, share(MEM, "[a, b]"))),
    "mem-nokeys": ("db.ts", swap(MEM, "void db; void a; void b;")),
    "mem-shared": ("db.ts", swap(MEM, MEM.replace("exclusive", "shared"))),
    "mem-Xarg": ("db.ts", swap(MEM, arg_loop(XARG) + "\n  " + MEM)),
    "mem-FUarg": ("db.ts", swap(MEM, MEM + arg_loop(FUARG))),
    "mem-dropshare": ("db.ts", swap("  await shareAccountRows(db, [a, b]);\n", "")),
    "rep-share": ("safety/routes.ts", swap(REP, share(REP, "[me, target]"))),
    "rep-nokeys": ("safety/routes.ts", swap(REP, "void lockPairKeys;")),
    "rep-exclusive": ("safety/routes.ts", swap(REP, REP.replace("shared", "exclusive"))),
    "lockcall-nokeys": ("calls/routes.ts", swap('await lockPairKeys(db, [initial.caller, initial.callee], "shared");', "")),
    "P-before-A": ("db.ts", swap(LOOP, P + LOOP)),
}

version, test, pattern = sys.argv[1:4]
backend = f"{BASE}/{version}/projects/yaarian/services/backend"
for name in sys.argv[4:]:
    path, mutate = M[name]
    target = f"{backend}/src/{path}"
    with open(target) as handle:
        original = handle.read()
    mutated = mutate(original)
    if name != "none" and mutated == original:
        print(name, "NOT APPLIED")
        continue
    with open(target, "w") as handle:
        handle.write(mutated)
    try:
        command = ["../../node_modules/.bin/vitest", "run", f"src/{test}"] + (["-t", pattern] if pattern else [])
        done = subprocess.run(command, cwd=backend, capture_output=True, text=True, timeout=280,
                              env={**os.environ, "YAARIAN_DB_TESTS": "1", "NO_COLOR": "1"})
        out = done.stdout + done.stderr
        with open(f"{BASE}/{version}-{test}-{name}.log", "w") as handle:
            handle.write(out)
        tests = " ".join(re.findall(r"^\s+Tests .*", out, re.M))
        lines = dict.fromkeys(x[:120] for x in re.findall(r"^ FAIL .*|^\w*Error: .*", out, re.M))
        print(f"[{version}/{test}] {name}: {tests} | {' ; '.join(lines)[:800]}", flush=True)
    finally:
        with open(target, "w") as handle:
            handle.write(original)
