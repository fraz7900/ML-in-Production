"""Prints one line per test of the broken-copy run. Usage: python3 -I show.py mutants-result.json"""
import json
import re
import sys

data = json.load(open(sys.argv[1]))
print(data["numTotalTests"], "tests,", data["numFailedTests"], "failed")
for suite in sorted(data["testResults"], key=lambda s: s["name"]):
    copy, file = re.search(r"services/(m_\w+)/src/(.+)$", suite["name"]).groups()
    print(copy, file, suite["status"], (suite.get("message") or "")[:200])
    for test in suite["assertionResults"]:
        reason = re.sub(r"\s+", " ", (test["failureMessages"] or [""])[0])[:230]
        print("   ", test["status"].upper(), test["title"][:70], "|", reason)
