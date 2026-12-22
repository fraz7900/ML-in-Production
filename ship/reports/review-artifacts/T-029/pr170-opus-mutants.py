"""PR #170 Opus review: run one mutant at a time (database files are serial). Usage: mut.py NAME..."""
import os, re, subprocess, sys

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "y", "alt")
R, C = "src/calls/routes.ts", "src/consent/routes.ts"
KEYS = 'await lockPairKeys(db, [initial.caller, initial.callee], "shared");'
SHARE = "await shareAccountRows(db, [initial.caller, initial.callee]);"
ROW = ('const call = await one<CallRow>(db,\n    "SELECT * FROM calls WHERE id = $1 AND (NOT $2::boolean OR state IN '
       "('ringing','accepted')) FOR UPDATE\", [id, live]);")
CK = 'await lockCallKey(db, pair, "exclusive");'
PSH = "\n      await shareAccountRows(db, pair);"
IMP = ("one, readAccounts, snapshot", "one, readAccounts, lockAccounts, shareAccountRows, snapshot")
IMPB = ("one, readAccounts, shareAccountRows,", "one, readAccounts, lockAccounts, shareAccountRows,")
LC, OLDT = "src/calls-keyed-lockcall.test.ts", "membership holder|legacy account"
SWEEP = 'await lockPairKeys(db, [row.account_a, row.account_b], "shared");'
WARM = "for (const account of [account_a, account_b]) {"
GET_A = ("await warmUp(db, friendship, await dbNow(db), deliver, services);\n      const facts = "
         "await pairFacts(db, id, me, config.warmup);")
GET_B = ("const early = await pairFacts(db, id, me, config.warmup);\n      await warmUp(db, friendship, await dbNow(db), deliver, services);\n"
         "      const facts = { ...(await pairFacts(db, id, me, config.warmup)), mine: early.mine, theirs: early.theirs };")
G, F1, K = "src/consent-s5b-guards.test.ts", "src/consent-s5b-fix1.test.ts", "src/consent-s5b-keyed.test.ts"
SAFE = "src/safety/routes.ts"
REP = [(SAFE, "await shareAccountRows(db, [me, target]);", "await lockAccounts(db, me, target);"),
       (SAFE, "shareAccountRows", "lockAccounts, shareAccountRows")]
STALE = [(C, "queueConsent(deliver, delivery, row, account, state);",
          "queueConsent(deliver, delivery, account === account_b ? friendship : row, account, state);")]

# name: (tree, edits, test file, -t filter)
M = {
    "ks-lockcall": ("head", [(R, *IMP), (R, KEYS, KEYS + "\n  " + SHARE)], LC, "FOR UPDATE probe on|control: F's parked"),
    "ks-post": ("head", [(R, *IMP), (R, CK, CK + PSH)], LC, "a POST parked"),
    "m1-new": ("head", [(R, KEYS + "\n  " + ROW, ROW + "\n  " + KEYS)], LC, OLDT),
    "m1-old": ("base", [(R, KEYS + "\n  " + SHARE + "\n  " + ROW, ROW + "\n  " + KEYS + "\n  " + SHARE)], LC, OLDT),
    "m2-new": ("head", [(R, KEYS, "")], LC, OLDT),
    "m2-old": ("base", [(R, KEYS, "")], LC, OLDT),
    "fu-new": ("head", [(R, *IMP), (R, KEYS, KEYS + "\n  await lockAccounts(db, initial.caller, initial.callee);")], LC, None),
    "fu-old": ("base", [(R, *IMPB), (R, SHARE, "await lockAccounts(db, initial.caller, initial.callee);")], LC, None),
    "drop-ks-old": ("base", [(R, SHARE, ""), (R, "await shareAccountRows(db, pair);", "")], LC, None),
    "m3": ("head", [(R, *IMP), (R, CK, CK + "\n      await lockAccounts(db, ...pair);")], "src/calls-keyed-create.test.ts", None),
    "m3-1641": ("head", [(R, *IMP), (R, CK, CK + "\n      await lockAccounts(db, ...pair);")], "src/calls-s3a-round1.test.ts", None),
    "report-fu-new": ("head", REP, "src/pr159-opus.test.ts", "1801"),
    "report-fu-old": ("base", REP, "src/pr159-opus.test.ts", "1801"),
    "2462-new": ("head", [(G, "until(async () => await waiting() === 2)", "until(async () => await waiting() >= 0)")], G, "H-123"),
    "2462-query": ("head", [(G, "h.granted AND NOT w.granted AND h.pid = $1", "h.granted AND NOT w.granted AND $1::int > 0")], G, "H-123"),
    "2463-new": ("head", [(C, WARM, "for (const account of [account_b]) {")], G, "H-122"),
    "2463-old": ("base", [(C, WARM, "for (const account of [account_b]) {")], G, "H-122"),
    "2464-new": ("head", [(C, SWEEP, "")], K, "mix|deadlock|40P01"),
    "2464-old": ("base", [(C, SWEEP, "")], K, "mix|deadlock|40P01"),
    "2481-get-new": ("head", [(C, GET_A, GET_B)], F1, None),
    "2481-get-old": ("base", [(C, GET_A, GET_B)], F1, None),
    "2481-b-new": ("head", STALE, F1, None),
    "2481-b-old": ("base", STALE, F1, None),
}


def run(name: str) -> None:
    tree, edits, test, flt = M[name]
    root = os.path.join(ROOT, tree)
    saved: dict[str, str] = {}
    try:
        for path, old, new in edits:
            full = os.path.join(root, path)
            text = open(full).read()
            saved.setdefault(full, text)
            if old not in text:
                print(f"{name}: NO ANCHOR {old[:60]!r}")
                return
            open(full, "w").write(text.replace(old, new, 1))
        cmd = ["npx", "vitest", "run", test, *(["-t", flt] if flt else [])]
        out = subprocess.run(cmd, cwd=root, capture_output=True, text=True, env={**os.environ, "YAARIAN_DB_TESTS": "1", "NO_COLOR": "1"})
        body = out.stdout + out.stderr
        tests = re.findall(r"^\s+Tests\s+(.*)$", body, re.M)
        fails = sorted(set(re.findall(r"FAIL\s+\S+ > (.*)", body)))
        errs = list(dict.fromkeys(re.findall(r"^((?:Assertion)?Error: .*|error: .*)$", body, re.M)))
        print(f"== {name}: {tests}")
        for line in fails[:9]:
            print("   red:", line.split(" > ")[-1][:120])
        for line in errs[:4]:
            print("   err:", line[:130])
    finally:
        for full, text in saved.items():
            open(full, "w").write(text)


for arg in sys.argv[1:]:
    run(arg)
    sys.stdout.flush()
