from hashlib import sha256
from pathlib import Path
import os
import re
import subprocess


artifacts = Path(__file__).resolve().parent
workspace = artifacts / "clean/projects/yaarian"
tracked_test = artifacts.parents[1] / "projects/yaarian/apps/mobile/__tests__/a7dFixes.test.ts"
test = workspace / "apps/mobile/__tests__/a7dFixes.test.ts"
source = workspace / "services/backend/src/auth/close-account.ts"
original_test = test.read_bytes()
original_source = source.read_text()
forwarding = "new HttpError(error.status, error.code, false, error.logCode)"
name = "the server's source has no other place that picks a word while it runs"
command = ["npm", "test", "-w", "@yaarian/mobile", "--", "--runInBand", "--no-cache",
           "__tests__/a7dFixes.test.ts", "-t", name]
if original_source.count(forwarding) != 1:
    raise SystemExit("Expected one forwarding expression in the scratch backend")

faults = [
    ("forwarding-baseline", original_source, None),
    ("forwarding-duplicate", original_source
     + f"\nfunction probeForward(error: HttpError) {{ return {forwarding}; }}\n", (1, 2)),
    ("forwarding-status-changed", original_source.replace(forwarding,
        "new HttpError(409, error.code, false, error.logCode)", 1), (1, 0)),
    ("forwarding-new-word-site", original_source
     + "\nfunction probeWord(word: ConstructorParameters<typeof HttpError>[1]) {"
       " return new HttpError(409, word, true); }\n", (7, 8)),
]

okay = True
try:
    test.write_bytes(tracked_test.read_bytes())
    for label, content, expected in faults:
        source.write_text(content)
        source_hash = sha256(source.read_bytes()).hexdigest()
        result = subprocess.run(command, cwd=workspace,
                                env={**os.environ, "CI": "1", "FORCE_COLOR": "0"},
                                capture_output=True, text=True, timeout=120)
        output = result.stdout + result.stderr
        (artifacts / f"{label}.log").write_text(f"{source.relative_to(workspace)} SHA-256 {source_hash}\n"
                                               f"exit {result.returncode}\n{output}")
        for line in output.splitlines():
            if re.match(r"^\s*(Test Suites:|Tests:|FAIL\s|●\s.*›)", line):
                print(f"{label} {line.strip()}", flush=True)
        if expected is None:
            okay &= result.returncode == 0 and "1 passed" in output
        else:
            ordinary_spaces = re.sub(r"[ \t]+", " ", output)
            okay &= (result.returncode == 1 and name in output
                     and f"Expected length: {expected[0]}" in ordinary_spaces
                     and f"Received length: {expected[1]}" in ordinary_spaces)
finally:
    source.write_text(original_source)
    test.write_bytes(original_test)

raise SystemExit(int(not okay))
