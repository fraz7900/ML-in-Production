# Run only in a second disposable head archive of apps/mobile, with delta.test.ts copied to __tests__.
from pathlib import Path
import subprocess

path = Path("src/sync/resource.ts")
src = path.read_text()
needle = "this.detached = true;"
assert src.count(needle) == 1
try:
    path.write_text(src.replace(needle, needle + "\n    this.cancelRetry?.();\n    this.cancelRetry = null;"))
    for tests in (["resource.test", "consentSyncRound1"], ["delta.test", "-t", "detaching retains"]):
        run = subprocess.run(["../../node_modules/.bin/jest", "--runInBand", *tests], capture_output=True, text=True)
        print(*tests, run.returncode)
        for line in (run.stdout+run.stderr).splitlines():
            if "●" in line or line.startswith(("Tests:", "    >", "FAIL", "    Expected length:", "    Received length:")):
                print(line)
finally:
    path.write_text(src)
