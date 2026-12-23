"""PR #183 delta check at 15874a5d: throwaway copies in data/pr183r2, one test file at a time. The worktree is not edited."""
import io
import json
import os
import re
import subprocess
import tarfile

ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-183-review-opus"
D = f"{ROOT}/data/pr183r2"
HEAD = "15874a5d5aea4072aaed9f3aec997a8afb4c9d8a"
SRC = "projects/yaarian/services/backend/src"
FACTS = "      const facts = await mintFacts(db, request.scope, services);\n"
WARM = "warmedUp: facts.warmed };"
MUTANTS = {
    "head": [],
    "noready": [("delivery.ts", "          if (socket.readyState !== socket.OPEN) return;\n          if (socket.bufferedAmount",
                 "          if (socket.bufferedAmount")],
    "stalegen": [("consent/notice.ts", "offerFor(current, recipient,", "offerFor(row as FriendRow, recipient,")],
    "warmbefore": [("consent/v3.ts", FACTS, "      const w = await warmedUpNow(db, friendshipId, services);\n" + FACTS),
                   ("consent/v3.ts", WARM, "warmedUp: w };")],
    "warmafter": [("consent/v3.ts", FACTS, FACTS + "      const w = await warmedUpNow(db, friendshipId, services);\n"),
                  ("consent/v3.ts", WARM, "warmedUp: w };")],
}


def once(text: str, old: str, new: str) -> str:
    assert text.count(old) == 1, (old, text.count(old))
    return text.replace(old, new)


def read(path: str) -> str:
    with open(path) as handle:
        return handle.read()


def write(path: str, text: str) -> None:
    with open(path, "w") as handle:
        handle.write(text)


def build(name: str) -> None:
    top = f"{D}/{name}"
    os.makedirs(top, exist_ok=True)
    data = subprocess.run(["git", "archive", HEAD, "projects/yaarian/services", "projects/yaarian/tsconfig.base.json",
                           "projects/yaarian/package.json"], cwd=ROOT, check=True, capture_output=True).stdout
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        tar.extractall(top, filter="data")
    for link in ("node_modules", "packages"):
        path = f"{top}/projects/yaarian/{link}"
        if not os.path.lexists(path):
            os.symlink(f"{ROOT}/projects/yaarian/{link}", path)
    for file, old, new in MUTANTS[name]:
        write(f"{top}/{SRC}/{file}", once(read(f"{top}/{SRC}/{file}"), old, new))


def gate601() -> str:
    """Case 601 as committed, 10 runs without and 10 with a 50 ms delay; records which transaction the gate holds."""
    text = read(f"{D}/head/{SRC}/consent-receipts.test.ts")
    start = text.index('  it("601 closing')
    case = text[start:text.index("  it.each([", start)]
    runs = '  it.each(Array.from({ length: 10 }, (_, i) => i))("%s %%i: 601 closing'
    plain = once(case, '  it("601 closing', runs % "plain")
    slow = once(once(case, '  it("601 closing', runs % "slow"), "      await gate.entered;\n",
                "      await gate.entered;\n      await delay(50);\n")
    text = text[:start] + plain + slow + text[start:]
    gate = text.index("function gateDispatcherRead(")
    body = once(text[gate:start], "      consumed = true;\n",
                "      consumed = true;\n      { const stack = new Error().stack ?? ''; appendFileSync(process.env.GATE_OUT!, "
                "`601 session-locked=${dispatchers.has(db as object)} job=${stack.includes('runNoticeJob')}\\n`); }\n")
    return 'import { appendFileSync } from "node:fs";\n' + text[:gate] + body + text[start:]


def gate_s5b() -> str:
    """The s5b mutual-rise 2401 case, 10 runs; records what the parked transaction reads next."""
    text = read(f"{D}/head/{SRC}/consent-s5b-dispatch.test.ts")
    text = once(text, '  it("2401 a confirm that commits during the mutual rise',
                '  it.each(Array.from({ length: 10 }, (_, i) => i))("run %i 2401 a confirm that commits during the mutual rise')
    text = once(text, "    const original = database.one;\n    let used = false;\n",
                "    const original = database.one;\n    let used = false;\n    let parked: unknown;\n")
    text = once(text, '      if (!used && sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) {\n        used = true;\n',
                '      if (parked === db && sql.includes("n.announced_a::text")) appendFileSync(process.env.GATE_OUT!, "s5b parked transaction then ran readNotice\\n");\n'
                '      if (!used && sql.includes("FROM sessions WHERE token_hash = $1 FOR SHARE")) {\n        used = true;\n        parked = db;\n'
                '        appendFileSync(process.env.GATE_OUT!, "s5b parked\\n");\n')
    return 'import { appendFileSync } from "node:fs";\n' + text


def run(copy: str, test: str, *extra: str) -> None:
    out, report = f"{D}/gate-{copy}-{test}.txt", f"{D}/report-{copy}-{test}.json"
    write(out, "")
    subprocess.run([f"{ROOT}/projects/yaarian/node_modules/.bin/vitest", "run", f"src/{test}", *extra, "--reporter=json",
                    f"--outputFile={report}"], cwd=f"{D}/{copy}/projects/yaarian/services/backend", capture_output=True,
                   env={**os.environ, "GATE_OUT": out})
    data = json.loads(read(report))
    print(f"== {copy} {test} passed={data['numPassedTests']} failed={data['numFailedTests']} skipped={data['numPendingTests']}")
    for result in data["testResults"]:
        if result.get("message"):
            print("  FILE:", result["message"][:300])
        groups: dict[str, list[int]] = {}
        for case in result["assertionResults"]:
            if case["status"] in ("passed", "failed"):
                key = re.sub(r" \d+", " N", case["title"], count=1)
                groups.setdefault(key, [0, 0])[case["status"] == "failed"] += 1
                if case["status"] == "failed" and groups[key][1] == 1:
                    print("  RED", case["title"][:90], "|", " ".join(case["failureMessages"][0].split())[:170])
        if extra:
            for key, (green, red) in groups.items():
                print(f"  {key[:70]}: green {green}, red {red}")
    lines = read(out).splitlines()
    for line in sorted(set(lines)):
        print(f"  gate: {lines.count(line)} x {line}")


for mutant in MUTANTS:
    build(mutant)
case601, case_s5b = gate601(), gate_s5b()
for mutant in ("head", "noready"):
    write(f"{D}/{mutant}/{SRC}/r2-601.test.ts", case601)
    run(mutant, "r2-601.test.ts", "-t", "(plain|slow) ")
for mutant in ("head", "stalegen"):
    write(f"{D}/{mutant}/{SRC}/r2-s5b.test.ts", case_s5b)
    run(mutant, "r2-s5b.test.ts", "-t", "run .* 2401")
for mutant in ("head", "warmbefore", "warmafter"):
    run(mutant, "consent-v3-mint-facts.test.ts")
for test in ("consent-receipts", "consent-s5b-dispatch"):
    run("head", f"{test}.test.ts")
