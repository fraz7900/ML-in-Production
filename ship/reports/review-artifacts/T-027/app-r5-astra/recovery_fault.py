"""Check whether the 434 test catches a missed reset when the old request is filtered."""
from pathlib import Path
import subprocess

scratch = Path(__file__).resolve().parent
app = scratch / "second/apps/mobile"
jest = scratch.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
profile = app / "src/screens/ProfileScreen.tsx"
test = app / "__tests__/unfriendAskAgain.test.ts"
original = profile.read_text()
saved = test.read_text()
condition = "again || canForgetFriend(askedKey, profile.accountId, readSeq)"
assert original.count(condition) == 1
try:
    profile.write_text(original.replace(condition,"again"))
    for mode in ("committed","earlier","restored"):
        if mode == "restored":
            profile.write_text(original)
        if mode == "earlier":
            start = saved.index("  async function lateSuccess(")
            revised = saved[start:].replace("profile([OLD], friends", "profile(friends === hanging ? [OLD] : [OLD_ONE], friends")
            test.write_text(saved[:start] + revised.replace("items: [OLD] as never", "items: [OLD_ONE] as never"))
        result = subprocess.run(["node",str(jest),"--runInBand","--runTestsByPath",
                                "__tests__/unfriendAskAgain.test.ts","__tests__/unfriend.test.ts","__tests__/recovery.test.ts"],
                                cwd=app,capture_output=True,text=True,timeout=250)
        output = result.stdout + result.stderr
        (scratch / ("recovery-"+mode+".txt")).write_text(output)
        print(mode,result.returncode)
        print("\n".join(line for line in output.splitlines() if "●" in line or "Tests:" in line or "PASS" in line))
finally:
    profile.write_text(original)
    test.write_text(saved)
