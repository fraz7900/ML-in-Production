"""Shows that phoneTestLiveKit.test.ts works on the real data/ folder: a killed run loses the noted container ID.

Usage: python3 jest-loses-id.py <scratch tree, as for mutants.py>. Exit 1 if the ID is lost.
"""

import pathlib
import subprocess
import sys
import time

root = pathlib.Path(sys.argv[1]).resolve()
id_file = root / "data/phone-test-livekit.id"
noted = "7" * 64 + "\n"
id_file.parent.mkdir(exist_ok=True)
id_file.write_text(noted)


def current() -> str | None:
    try:
        return id_file.read_text()
    except FileNotFoundError:
        return None


run = subprocess.Popen(
    ["node", str(root / "node_modules/jest/bin/jest.js"), "--runInBand", "--rootDir", str(root / "apps/mobile"), "phoneTestLiveKit"],
    cwd=root / "apps/mobile", stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
)
deadline = time.monotonic() + 20
while current() == noted and run.poll() is None and time.monotonic() < deadline:
    time.sleep(0.002)
alive = run.poll() is None
run.kill()
run.wait()
time.sleep(1)
print(f"jest was still running when killed: {alive}; noted ID kept: {current() == noted}")
sys.exit(0 if current() == noted else 1)
