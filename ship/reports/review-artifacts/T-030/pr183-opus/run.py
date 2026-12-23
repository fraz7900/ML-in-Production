"""Run one test file at a time in the given copies: run.py <file> [-t pattern] -- copy [copy...]. Prints counts and failing names."""
import json
import subprocess
import sys

ROOT = "/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-030-183-review-opus"
split = sys.argv.index("--")
test, extra, copies = sys.argv[1], sys.argv[2:split], sys.argv[split + 1:]
for copy in copies:
    base = f"{ROOT}/projects/yaarian" if copy == "worktree" else f"{ROOT}/data/pr183/copies/{copy}/projects/yaarian"
    report = f"{ROOT}/data/pr183/reports/{copy}-{test}.json"
    done = subprocess.run([f"{ROOT}/projects/yaarian/node_modules/.bin/vitest", "run", f"src/{test}", *extra,
                           "--reporter=json", f"--outputFile={report}"], cwd=f"{base}/services/backend",
                          capture_output=True, text=True)
    try:
        with open(report) as handle:
            data = json.load(handle)
    except (OSError, ValueError):
        print(copy, "NO REPORT", done.stdout[-1500:], done.stderr[-1500:])
        continue
    subprocess.run(["truncate", "-s", "0", report], check=True)
    print(f"== {copy} {test} exit={done.returncode} passed={data['numPassedTests']} failed={data['numFailedTests']} "
          f"skipped={data['numPendingTests']}")
    for result in data["testResults"]:
        if result.get("message"):
            print("  FILE:", result["message"][:400])
        for case in result["assertionResults"]:
            if case["status"] == "failed":
                print("  RED", case["title"], "|", case["failureMessages"][0].split("\n")[0][:170])
