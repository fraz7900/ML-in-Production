"""Runs phoneTestLiveKit.test.ts against broken copies of the script and compose file.

Usage: python3 mutants.py <scratch tree>
The tree is a copy of projects/yaarian (scripts/, infra/, apps/mobile/{package.json,tsconfig.json,__tests__})
with node_modules linked to the real ones. Never point it at the repository itself: it rewrites the two files.
Exit 1 if any broken copy still passes. The unchanged copy must pass.
"""

import pathlib
import subprocess
import sys

root = pathlib.Path(sys.argv[1]).resolve()
script = root / "scripts/phone-test-livekit.sh"
compose = root / "infra/docker-compose.phone-test.yml"
S, Y = script.read_text(), compose.read_text()
STOP = '  docker stop "${cid}" >/dev/null'


def swap(text: str, old: str, new: str) -> str:
    assert old in text, old
    return text.replace(old, new, 1)


CASES = [
    ("unchanged", script, S),
    ("stop also runs: docker stop yaarian-livekit-1", script, swap(S, STOP, STOP + "\n  docker stop yaarian-livekit-1 >/dev/null")),
    ("stop also runs: docker restart", script, swap(S, STOP, STOP + '\n  docker restart "${cid}" >/dev/null')),
    ("stop also runs: docker rm", script, swap(S, STOP, STOP + '\n  docker rm "${cid}" >/dev/null')),
    ("start uses the shared compose file", script, swap(S, "infra/docker-compose.phone-test.yml", "infra/docker-compose.yml")),
    ("start skips the final check", script, swap(S, "      cmd_check\n", "      :\n")),
    ("start waits on an unhealthy container", script, swap(S, '&& "${state}" != "true none" ]]', '&& "${state}" != "true none" && "${state}" != "true unhealthy" ]]')),
    ("check accepts a stopped container", script, swap(S, 'if [[ "${state}" != "true healthy" ]]', 'if [[ "${state#* }" != "healthy" ]]')),
    ("check compares part of the config line", script, swap(S, 'if [[ "${matched_val}" != "${EXPECTED_CONFIG}" ]]', 'if [[ "${matched_val}" != *force_tcp* || "${matched_val}" != *17881* ]]')),
    ("malformed ID accepted", script, swap(S, 'if [[ ! "${cid}" =~ ^[0-9a-f]{64}$ ]]', "if false")),
    ("stop goes on when the log cannot be saved", script, swap(S, 'if ! docker logs "${cid}" > "${log_file}" 2>&1; then', 'docker logs "${cid}" > "${log_file}" 2>&1 || true; if false; then')),
    ("compose file: force_tcp false", compose, swap(Y, '"force_tcp":true', '"force_tcp":false')),
    ("compose file: no --node-ip", compose, swap(Y, '"--node-ip", "127.0.0.1", ', "")),
]

survivors = 0
for name, path, text in CASES:
    path.write_text(text)
    try:
        run = subprocess.run(
            [str(root / "node_modules/.bin/jest"), "--runInBand", "--rootDir", str(root / "apps/mobile"), "phoneTestLiveKit", "-t", "phone-test"],
            cwd=root / "apps/mobile", capture_output=True, text=True, timeout=60, check=False,
        )
    finally:
        script.write_text(S)
        compose.write_text(Y)
    passed = run.returncode == 0
    if name == "unchanged":
        assert passed, run.stderr[-2000:]
    survivors += passed and name != "unchanged"
    print(f"{'tests PASS' if passed else 'tests fail'}  {name}", flush=True)
sys.exit(1 if survivors else 0)
