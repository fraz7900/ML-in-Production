"""Run from repo root with python3 -B. Optional argument is a Git ref."""
from pathlib import Path
import re
import subprocess
import sys

def read(path):
    ref = sys.argv[1] if len(sys.argv) > 1 else "045947f"
    return subprocess.check_output(["git","show",ref+":projects/yaarian/"+path],text=True)

doc = read("apps/mobile/docs/native-build.md")
config = read("apps/mobile/src/config.ts")
shared = read("packages/shared/src/calls.ts")
log = Path(__file__).with_name("astra-evidence.txt").read_text()
assert "serverUrl: liveKitServerUrlSchema" in shared and "resolveBackendOrigins" in config
assert "BLUETOOTH maxSdkVersion=30" in log and "BLUETOOTH maxSdkVersion=absent" in log
assert "59 including 53" in log and "546 executed, 32 up-to-date" in log
for line in doc.splitlines():
    if "./gradlew" in line:
        assert "-Pandroid.builder.sdkDownload=false" in line and "--init-script" not in line
# Flag the current contradicted claims for manual review when the text changes.
cases = [
    ("Redact home path and non-loopback addresses",
     not re.search(r"/home/[^/]+/|--bind \d+\.|nodeIP[^\n]*?\b172\.\d+\.\d+\.\d+",doc)),
    ("Report Expo's permission override and distinguish Kotlin warning types",
     "maxSdkVersion" in doc and "all deprecation notices" not in doc),
    ("Distinguish backend origins from room-token serverUrl",
     "signalling URL is built in `src/config.ts`" not in doc or "serverUrl" in config),
    ("Avoid automatic ICE selection guarantees",
     "ICE-TCP is chosen automatically once UDP pairs fail" not in doc),
    ("Respect Gradle up-to-date tasks","every task ran" not in doc),
]
for i,(label,ok) in enumerate(cases,1):
    print(f"F-T-020-{i} {'PASS' if ok else 'FAIL'} {label}")
sys.exit(int(not all(ok for _,ok in cases)))
