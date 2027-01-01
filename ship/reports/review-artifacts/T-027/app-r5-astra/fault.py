"""Run only under the review lock. Compare removal of the condition at each head."""
from pathlib import Path
import subprocess
import re

scratch = Path(__file__).resolve().parent
jest = scratch.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
condition = "if (canForgetFriend(key, friend, startedAt)) "
for name in ("first", "second"):
    app = scratch / name / "apps/mobile"
    source = app / "src/viewmodel/unfriend.ts"
    tests = ["__tests__/unfriend.test.ts","__tests__/extra4.test.ts"]
    if name == "second":
        tests.append("__tests__/unfriendAskAgain.test.ts")
    pattern = "^(?!491:|482: send again)" if name == "first" else "^(?!491:)"
    saved = source.read_text()
    assert saved.count(condition) == 1
    try:
        source.write_text(saved.replace(condition,""))
        result = subprocess.run(["node",str(jest),"--runInBand","--runTestsByPath",*tests,"-t",pattern],
                                cwd=app, capture_output=True, text=True, timeout=260)
        output = result.stdout + result.stderr
        (scratch / (name+"-fault.txt")).write_text(output)
        print(name,result.returncode)
        print("\n".join(line for line in output.splitlines() if re.search("●|Tests:|FAIL",line)))
    finally:
        source.write_text(saved)
    assert source.read_text() == saved
