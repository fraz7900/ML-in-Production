"""Runs phoneTestLiveKit.test.ts against broken copies of the script and compose file (round 2).

Usage: python3 mutants2.py <scratch tree>. The tree is a copy of projects/yaarian (scripts/, infra/, apps/mobile/
{package.json,tsconfig.json,__tests__}) with node_modules linked. Never the repository itself: two files are rewritten.
Exit 1 if a broken copy still passes. Sets: r1 = the twelve of round 1, r2 = new ones inside the delta.
"""
import pathlib, subprocess, sys

root = pathlib.Path(sys.argv[1]).resolve()
script, compose = root / "scripts/phone-test-livekit.sh", root / "infra/docker-compose.phone-test.yml"
S, Y = script.read_text(), compose.read_text()
STOP = '  docker stop "${cid}" >/dev/null'


def sw(t, old, new):
    assert old in t, old
    return t.replace(old, new, 1)


LIST_FAIL = '|| fail "Could not list running containers for ${PROJECT_NAME}; nothing was changed."'
C = [
    ("--", "unchanged", script, S),
    ("r1", "stop also stops yaarian-livekit-1", script, sw(S, STOP, STOP + "\n  docker stop yaarian-livekit-1 >/dev/null")),
    ("r1", "stop also restarts", script, sw(S, STOP, STOP + '\n  docker restart "${cid}" >/dev/null')),
    ("r1", "stop also removes", script, sw(S, STOP, STOP + '\n  docker rm "${cid}" >/dev/null')),
    ("r1", "start uses the shared compose file", script, sw(S, "infra/docker-compose.phone-test.yml", "infra/docker-compose.yml")),
    ("r1", "start skips the final check", script, sw(S, '  cid="${ids}"\n  check_container "${cid}" 1', '  cid="${ids}"')),
    ("r1", "check accepts an unhealthy container", script, sw(S, '"${require_healthy}" -eq 1 && "${state}" != "true healthy"', '"${require_healthy}" -eq 9')),
    ("r1", "check accepts a stopped container (both guards off)", script, sw(sw(S, '"${state}" != "true healthy" ]]', '"${state#* }" != "healthy" ]]'), '"${state%% *}" != "true"', '"${state%% *}" == "x"')),
    ("r1", "check compares part of the config line", script, sw(S, '"${matched_val}" == "${EXPECTED_CONFIG}"', '"${matched_val}" == *17881*')),
    ("r1", "a malformed ID is accepted", script, sw(S, 'if [[ ! "${ids}" =~ ^[0-9a-f]{64}$ ]]', "if false")),
    ("r1", "stop goes on when the log is not saved", script, sw(S, '|| fail "Could not save logs for container ${cid:0:12} before stopping; container was not stopped."', "|| true")),
    ("r1", "compose: force_tcp false", compose, sw(Y, '"force_tcp":true', '"force_tcp":false')),
    ("r1", "compose: no --node-ip", compose, sw(Y, '"--node-ip", "127.0.0.1", ', "")),
    ("r2", "docker ps fails -> treated as 'Nothing runs', exit 0", script, sw(S, LIST_FAIL, "|| ids=''")),
    ("r2", "project label is read but not compared", script, sw(S, '[[ "${project}" == "${PROJECT_NAME}" ]]', "true")),
    ("r2", "docker inspect fails -> ignored", script, sw(S, '|| fail "Could not inspect container ${cid:0:12}."', "|| true")),
    ("r2", "docker port fails -> no message, still refused by comparison", script, sw(S, '|| fail "Could not read published ports of container ${cid:0:12}."', "|| true")),
    ("r2", "docker stop fails -> 'Stopped container', exit 0", script, sw(S, STOP, STOP + " || true")),
    ("r2", "compose up fails -> goes on", script, sw(S, '60 "${SERVICE_NAME}"', '60 "${SERVICE_NAME}" || true')),
    ("r2", "two running: takes the first", script, sw(S, '  if [[ "${count}" -ne 1 ]]; then', '  ids="${ids%%$\'\\n\'*}"\n  if false; then')),
    ("r2", "stop refuses an unhealthy container", script, sw(S, 'check_container "${cid}" 0', 'check_container "${cid}" 1')),
    ("r2", "port probe error counts as free", script, sw(S, '[[ "${rc}" -eq 1 ]] || fail "Could not check', '[[ "${rc}" -ge 1 ]] || fail "Could not check')),
    ("r2", "check exits 0 when nothing runs", script, sw(S, '|| fail "No running ${PROJECT_NAME} container."', '|| { echo none; return 0; }')),
]
left = 0
for kind, name, path, text in C:
    path.write_text(text)
    try:
        run = subprocess.run([str(root / "node_modules/.bin/jest"), "--runInBand", "--rootDir", str(root / "apps/mobile"), "phoneTestLiveKit", "-t", "phone-test"],
                             cwd=root / "apps/mobile", capture_output=True, text=True, timeout=60, check=False)
    finally:
        script.write_text(S); compose.write_text(Y)
    ok = run.returncode == 0
    assert ok or kind != "--", run.stderr[-3000:]
    left += ok and kind != "--"
    print(f"{kind}  {'SURVIVES' if ok and kind != '--' else 'passes' if ok else 'caught'}  {name}", flush=True)
sys.exit(bool(left))
