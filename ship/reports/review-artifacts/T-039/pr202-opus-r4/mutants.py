#!/usr/bin/env python3
"""Broken copies of e2e-media.ts and phone-test-livekit.sh, run against the PR's own tests.
Run from the repository root: python3 data/r4/mutants.py media|script. Copies go to data/r4m (scratch)."""
import json, os, re, shutil, subprocess as sp, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
R = Path(__file__).resolve().parents[2]; Y = R / "projects/yaarian"; W = R / "data/r4m"
A311 = "      assert(\n        sidePairDeltaSent + pairAudioCounterSkewBytes >= sideAudioDeltaSent &&\n          sidePairDeltaReceived + pairAudioCounterSkewBytes >= sideAudioDeltaReceived,"
MEDIA = {
 "control": ("", ""),
 "optional-local (assert removed)": ("    assert(local, `${label}: checked candidate pair is missing local candidate stats`);\n", ""),
 "optional-local (local?.protocol, checked only if there)": [("    assert(local, `${label}: checked candidate pair is missing local candidate stats`);\n", ""), ("local.protocol?", "local?.protocol?"), ("    assert.equal(localProtocol,", "    if (local) assert.equal(localProtocol,")],
 "drop SENT against audio": ("sidePairDeltaSent + pairAudioCounterSkewBytes >= sideAudioDeltaSent &&", "true &&"),
 "drop RECEIVED against audio": ("sidePairDeltaReceived + pairAudioCounterSkewBytes >= sideAudioDeltaReceived,", "true,"),
 "drop both against audio": (A311, "      assert(true,"),
 "sides summed, SENT only": ("sidePairDeltaSent + pairAudioCounterSkewBytes >= sideAudioDeltaSent", "totalPairDeltaSent + sidePairDeltaSent + pairAudioCounterSkewBytes >= totalAudioDeltaSent + sideAudioDeltaSent"),
 "sides summed, RECEIVED only": ("sidePairDeltaReceived + pairAudioCounterSkewBytes >= sideAudioDeltaReceived", "totalPairDeltaReceived + sidePairDeltaReceived + pairAudioCounterSkewBytes >= totalAudioDeltaReceived + sideAudioDeltaReceived"),
 "growth > 0: SENT only dropped": ("sidePairDeltaSent > 0n && sidePairDeltaReceived > 0n", "sidePairDeltaReceived > 0n"),
 "growth > 0: dropped": ("sidePairDeltaSent > 0n && sidePairDeltaReceived > 0n", "true"),
 "retired pair: no growth needed": ("assert(sideSelectedGrew,", "assert(true,"),
 "retired pair: one direction is enough": ("dSent > 0n && dRecv > 0n", "(dSent > 0n || dRecv > 0n)"),
 "always the loose rule": ("if (sidePairGone) {", "if (true) {"),
 "tolerance 5000": ("pairAudioCounterSkewBytes = 256n", "pairAudioCounterSkewBytes = 5000n"),
 "no remote protocol": ('assert.equal(remoteProtocol, "tcp"', 'assert.ok(true || "tcp"'),
 "no local protocol": ('assert.equal(localProtocol, "tcp"', 'assert.ok(true || "tcp"'),
 "no port": ("assert.equal(remote.port, expectedPort,", "assert.ok(true ||expectedPort,"),
 "no loopback": ("assert(isLoopbackAddress(remote.address),", "assert(true,"),
 "selected need not resolve": ("allPairs.has(transport.selectedPairId),", "true,"),
 "no transport needed": ("assert(transports.length > 0,", "assert(true,"),
 "audio of any transport": ("if (!entry.transportId || !verifiedTransportIds.has(entry.transportId)) continue;", ""),
 "packet growth: dropped": ("audioPacketDeltaSent > 0n && audioPacketDeltaReceived > 0n", "true"),
 "tone verdict dropped": ("assert(results.every((result) => result.status === \"fulfilled\"), audioFailure);", ""),
 "tone verdict not called": ("    assertTonesHeard(results);\n", ""),
}
S = "scripts/phone-test-livekit.sh"
SCRIPT = {
 "control": ("", ""),
 "ps error ignored": ('|| fail "Could not list running containers for ${PROJECT_NAME}; nothing was changed."', "|| true"),
 "id: anything goes": ("^[0-9a-f]{64}$", "."),
 "inspect error ignored": ('|| fail "Could not inspect container ${2:0:12}."', "|| true"),
 "project label unchecked": ('[[ "${project_json}" == "${expected_project}" ]]', "true"),
 "service label unchecked": ('[[ "${service_json}" == "${expected_service}" ]]', "true"),
 "image unchecked": ('[[ "${image_json}" == "${expected_image_json}" ]]', "true"),
 "state unchecked": ("[[ \"${state_json}\" == '\"true healthy\"' ]]", "true"),
 "config prefix": ("matches[0] !== `LIVEKIT_CONFIG=${expected}`", "!matches[0].startsWith(`LIVEKIT_CONFIG=${expected}`)"),
 "config: several entries allowed": ("matches.length !== 1 ||", "matches.length < 1 ||"),
 "port error ignored": ('LC_ALL=C sort)" \\\n    || fail', 'LC_ALL=C sort)" || true \\\n    || fail'),
 "ports unchecked": ('[[ "${ports_out}" == "${EXPECTED_PORTS}" ]]', "true"),
 "lock not taken": ("if flock -n -E 75 9; then", "if true; then"),
 "any flock error is exit 3": ('[[ "${rc}" -eq 75 ]]', "true"),
 "lock released before compose": ('  docker compose -p', '  exec 9>&-\n  docker compose -p'),
 "lock after the look-up": None,
 "compose does not hold the lock": ('up -d --no-deps', 'up -d 9>&- --no-deps'),
 "lock file in data/ of the checkout": ("/tmp/yaarian-phone-test-livekit.lock", "${SCRIPT_DIR}/x.lock"),
 "probe code 1 = free": ('[[ "${rc}" -eq 10 ]]', '[[ "${rc}" -eq 10 || "${rc}" -eq 1 ]]'),
 "compose error ignored": ('|| fail "docker compose up did not finish;', '|| true "docker compose up did not finish;'),
 "no mkdir": ('mkdir -p "${DATA_DIR}"', "true"),
 "mkdir without own message": ('|| fail "Could not create log directory ${DATA_DIR}; container ${cid:0:12} was not stopped."', "|| exit 1"),
 "warning after the log": None,
 "logs error ignored": ('|| fail "Could not save logs for container ${cid:0:12} before stopping; container was not stopped."', "|| true"),
 "scan error ignored": ('[[ "${rc}" -eq 1 ]] && count=0', "count=0"),
 "stop error ignored": ('|| fail "docker stop did not finish; container ${cid:0:12} may still run. Run stop again."', "|| true"),
 "no umask": ("  umask 077\n", ""),
 "started container unchecked": ('  check_container "${cid}"\n  echo "OK', '  echo "OK'),
}
def mutate(text, m):
    for a, b in (m if isinstance(m, list) else [m]):
        if a: assert text.count(a) >= 1, a; text = text.replace(a, b, 1)
    return text
def special(name, t):
    if name == "lock after the look-up":
        a, b = t.index('  exec 9>>"'), t.index('  cid="$(find_running)"\n  if [[ -n "${cid}" ]]; then\n    echo "Already'); c = t.index("  for port in 17880"); return t[:a] + t[b:c] + t[a:b] + t[c:]
    w = next(l for l in t.splitlines(True) if 'echo "Do not share this file: it holds' in l); t = t.replace(w, ""); k = '  if count="$(grep'; return t.replace(k, w + k)
def media():
    (W / "media").mkdir(parents=True, exist_ok=True); nm = W / "node_modules"
    if not nm.exists(): nm.symlink_to(Y / "node_modules")
    (W / "package.json").write_text('{"type":"module"}')
    def one(kv):
        n, m = kv; d = W / "media" / re.sub(r"\W+", "-", n); d.mkdir(exist_ok=True)
        (d / "e2e-media.ts").write_text(mutate((Y / "scripts/e2e-media.ts").read_text(), m)); shutil.copy(Y / "scripts/e2e-media-tcp.test.ts", d)
        p = sp.run([Y / "node_modules/.bin/tsx", "--test", "--test-reporter=tap", d / "e2e-media-tcp.test.ts"], capture_output=True, text=True, cwd=W)
        return n, p.returncode, re.findall(r"^\s*not ok \d+ - (.*)$", p.stdout, re.M)
    with ThreadPoolExecutor(5) as ex:
        for n, c, bad in ex.map(one, MEDIA.items()): print(f"{'SURVIVES' if c == 0 else 'caught  '} | {n} | {'; '.join(b[:60] for b in bad if '/' not in b[:2])[:200]}")
def script():
    base = (Y / S).read_text(); names = {}; root = W / "jest"; root.mkdir(parents=True, exist_ok=True)
    pj = json.loads((Y / "apps/mobile/package.json").read_text())
    (root / "package.json").write_text(json.dumps({"name": "r4m", "jest": {"testEnvironment": "node", "transform": {r"\.ts$": [str(Y / "node_modules/babel-jest"), {"presets": [str(Y / "node_modules/babel-preset-expo")]}]}, "haste": {"enableSymlinks": False}}}))
    for i, (n, m) in enumerate(SCRIPT.items()):
        d = root / f"m{i:02d}"; names[f"m{i:02d}"] = n
        for s in ("scripts", "infra", "apps/mobile/__tests__"): (d / s).mkdir(parents=True, exist_ok=True)
        t = special(n, base) if m is None else mutate(base, m); assert n == "control" or t != base, n
        assert sp.run(["bash", "-n"], input=t, text=True).returncode == 0, n
        (d / S).write_text(t); [shutil.copy(f, d / "infra") for f in (Y / "infra").glob("*.yml")]
        shutil.copy(Y / "apps/mobile/__tests__/phoneTestLiveKit.test.ts", d / "apps/mobile/__tests__")
    out = root / "out.json"
    p = sp.run([Y / "node_modules/.bin/jest", "--rootDir", root, "--config", root / "package.json", "--maxWorkers=6", "-t", "phone-test-livekit.sh", "--json", f"--outputFile={out}"], capture_output=True, text=True, cwd=root)
    if not out.exists(): print(p.stderr[-3000:]); return
    for t in sorted(json.loads(out.read_text())["testResults"], key=lambda t: t["name"]):
        n = names[re.search(r"/(m\d\d)/", t["name"])[1]]; bad = [a["title"][:70] for a in t["assertionResults"] if a["status"] == "failed"]
        print(f"{'SURVIVES' if not bad and not t['message'] else 'caught  '} | {n} | {'; '.join(bad)[:220]}{t['message'][:200] if t['status'] != 'passed' and not bad else ''}")
{"media": media, "script": script}[sys.argv[1]]()
