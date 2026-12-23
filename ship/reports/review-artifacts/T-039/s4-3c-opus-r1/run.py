#!/usr/bin/env python3
"""Broken copies against the PR's own tests, and the live flow of e2e-media.ts with a double of the media library.
Run from the repository root: python3 data/s43c-opus-r1/run.py media|live|script [workers]
Writes only below data/s43c-opus-r1/work. No Docker, no LiveKit."""
import json, os, re, shutil, subprocess as sp, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

H = Path(__file__).resolve().parent
R = H.parents[1]
Y = R / "projects/yaarian"
W = H / "work"
WORKERS = int(sys.argv[2]) if len(sys.argv) > 2 else 1
BASE = "50b8f35e"
STRICT = "if (strictAudioTransport && (entry.bytes > 0n || entry.packets > 0n)) {"
TONES = "  assertTonesHeard(results);\n  if (expectedPort"
MEDIA = {
    "control": ("", ""),
    "261: SENT not compared with audio": ("sidePairDeltaSent + pairAudioCounterSkewBytes >= sideAudioDeltaSent &&", "true &&"),
    "261: RECEIVED not compared with audio": ("sidePairDeltaReceived + pairAudioCounterSkewBytes >= sideAudioDeltaReceived,", "true,"),
    "261: sides summed, SENT": ("sidePairDeltaSent + pairAudioCounterSkewBytes >= sideAudioDeltaSent", "totalPairDeltaSent + sidePairDeltaSent + pairAudioCounterSkewBytes >= totalAudioDeltaSent + sideAudioDeltaSent"),
    "261: sides summed, RECEIVED": ("sidePairDeltaReceived + pairAudioCounterSkewBytes >= sideAudioDeltaReceived", "totalPairDeltaReceived + sidePairDeltaReceived + pairAudioCounterSkewBytes >= totalAudioDeltaReceived + sideAudioDeltaReceived"),
    "261: growth, SENT dropped": ("sidePairDeltaSent > 0n && sidePairDeltaReceived > 0n", "sidePairDeltaReceived > 0n"),
    "261: growth, RECEIVED dropped": ("sidePairDeltaSent > 0n && sidePairDeltaReceived > 0n", "sidePairDeltaSent > 0n"),
    "261: retired pair needs no growth": ("assert(sideSelectedGrew,", "assert(true,"),
    "261: retired pair, one direction is enough": ("dSent > 0n && dRecv > 0n", "(dSent > 0n || dRecv > 0n)"),
    "228: tone verdict gone from verifyPostToneStats": (TONES, "  if (expectedPort"),
    "228: live flow passes no results": ("verifyPostToneStats(results, statsBefore", "verifyPostToneStats([], statsBefore"),
    "228: live flow never calls the verdict": ("    for (const line of verifyPostToneStats(results, statsBefore, statsAfter, expectedTcpPort)) {\n      console.log(line);\n    }\n", ""),
    "263: final look tolerant": ("inspectTcpTransport(after, expectedPort, peerLabel, true)", "inspectTcpTransport(after, expectedPort, peerLabel, false)"),
    "263: first look strict": ("inspectTcpTransport(before, expectedPort, peerLabel, false)", "inspectTcpTransport(before, expectedPort, peerLabel, true)"),
    "263: missing id tolerated": (STRICT, STRICT.replace("strictAudioTransport &&", "strictAudioTransport && entry.transportId &&")),
    "263: unknown id tolerated": (STRICT, STRICT.replace("strictAudioTransport &&", "strictAudioTransport && !entry.transportId &&")),
    "263: zero entries refused too": (STRICT, "if (strictAudioTransport) {"),
    "263: received audio tolerated": (STRICT, STRICT.replace("strictAudioTransport &&", 'strictAudioTransport && entry.kind === "outboundRtp" &&')),
    "263: empty side tolerated": ("if (strictAudioTransport && hasAudioTraffic(list)) {", "if (false) {"),
    "263: empty side, sent audio tolerated": ('if (entry.stats.case === "outboundRtp" && entry.stats.value.stream?.kind === "audio") {\n      return', "if (false) {\n      return"),
    "281: only active pairs compared": ("if (!end.allPairIds.has(startId))", "if (!end.pairs.has(startId))"),
}
LOCK = "/tmp/yaarian-phone-test-livekit.lock"
SCRIPT = {
    "control": ("", ""),
    "262: json_quote without fail": (' \\\n    || fail "Could not run node."', ""),
    "262: node errors shown": ("' \"${EXPECTED_CONFIG}\" 2>/dev/null \\", "' \"${EXPECTED_CONFIG}\" \\"),
    "261: several configs allowed": ("matches.length !== 1 ||", "matches.length < 1 ||"),
    "261: lock released before compose": ("  docker compose -p", "  exec 9>&-\n  docker compose -p"),
    "261: compose does not hold the lock": ("up -d --no-deps", "up -d 9>&- --no-deps"),
    "261: lock file in the checkout": (LOCK, "${SCRIPT_DIR}/x.lock"),
}


def mutate(text, change):
    a, b = change
    if not a:
        return text
    assert text.count(a) == 1, (text.count(a), a)
    return text.replace(a, b)


def slug(name):
    return re.sub(r"\W+", "-", name)


def fresh(path):
    path.mkdir(parents=True, exist_ok=True)
    return path


def media():
    fresh(W)
    if not (W / "node_modules").exists():
        (W / "node_modules").symlink_to(Y / "node_modules")
    (W / "package.json").write_text('{"type":"module"}')
    source = (Y / "scripts/e2e-media.ts").read_text()

    def one(item):
        name, change = item
        d = fresh(W / "media" / slug(name))
        (d / "e2e-media.ts").write_text(mutate(source, change))
        shutil.copy(Y / "scripts/e2e-media-tcp.test.ts", d)
        p = sp.run([Y / "node_modules/.bin/tsx", "--test", "--test-reporter=tap", d / "e2e-media-tcp.test.ts"], capture_output=True, text=True, cwd=W, timeout=60)
        ran = re.search(r"^# tests (\d+)", p.stdout, re.M)
        bad = re.findall(r"^\s*not ok \d+ - (.*)$", p.stdout, re.M)
        return name, p.returncode, ran and ran[1], [b[:60] for b in bad if "/" not in b[:2]]

    with ThreadPoolExecutor(WORKERS) as ex:
        for name, code, ran, bad in ex.map(one, MEDIA.items()):
            print(f"{'SURVIVES' if code == 0 else 'caught  '} | {name} | tests {ran} | {'; '.join(bad)}", flush=True)


def live():
    base = sp.run(["git", "show", f"{BASE}:projects/yaarian/scripts/e2e-media.ts"], capture_output=True, text=True, cwd=R, check=True).stdout
    head = (Y / "scripts/e2e-media.ts").read_text()
    sources = {"base": base, "head": head,
               "head, no results passed": mutate(head, MEDIA["228: live flow passes no results"])}
    parent = ("const {fork}=require('node:child_process');const c=fork(process.argv[1],{execArgv:['--import',process.argv[2]],"
              "stdio:['ignore','inherit','inherit','ipc']});const ids=['a','b'];"
              "c.send({callId:'room',peers:ids.map((id,index)=>({identity:id,name:id,access:{serverUrl:'ws://localhost:7880',token:JSON.stringify({name:'room',peers:ids,index})}}))});"
              "c.on('exit',(code)=>console.log('EXIT '+code));")
    for name, text in sources.items():
        d = fresh(W / "live" / slug(name))
        (d / "package.json").write_text('{"type":"module"}')
        (d / "e2e-media.ts").write_text(text)
        shutil.copytree(H / "fake-rtc", d / "node_modules/@livekit/rtc-node", dirs_exist_ok=True)
        for mode in ("good", "silent", "lost"):
            for port in ("17881", ""):
                env = {**os.environ, "FAKE_CASE": mode, "E2E_EXPECT_TCP_PORT": port}
                p = sp.run(["node", "-e", parent, str(d / "e2e-media.ts"), (Y / "node_modules/tsx/dist/loader.mjs").as_uri()], capture_output=True, text=True, env=env, timeout=30)
                print(f"{name} | {mode} | {'TCP proof' if port else 'plain    '} | {' / '.join((p.stdout + p.stderr).split(chr(10)))[:260]}", flush=True)


def script():
    root = fresh(W / "jest")
    (root / "package.json").write_text(json.dumps({"name": "s43c", "jest": {"testEnvironment": "node", "transform": {r"\.ts$": [str(Y / "node_modules/babel-jest"), {"presets": [str(Y / "node_modules/babel-preset-expo")]}]}}}))
    source = (Y / "scripts/phone-test-livekit.sh").read_text()
    names = {}
    for i, (name, change) in enumerate(SCRIPT.items()):
        d = root / f"m{i:02d}"
        names[f"m{i:02d}"] = name
        for s in ("scripts", "infra", "apps/mobile/__tests__"):
            fresh(d / s)
        text = mutate(source, change)
        assert sp.run(["bash", "-n"], input=text, text=True).returncode == 0, name
        (d / "scripts/phone-test-livekit.sh").write_text(text)
        for f in (Y / "infra").glob("*.yml"):
            shutil.copy(f, d / "infra")
        shutil.copy(Y / "apps/mobile/__tests__/phoneTestLiveKit.test.ts", d / "apps/mobile/__tests__")
    out = root / "out.json"
    p = sp.run([Y / "node_modules/.bin/jest", "--rootDir", root, "--config", root / "package.json", f"--maxWorkers={WORKERS}", "-t", "scripts/phone-test-livekit.sh", "--json", f"--outputFile={out}"], capture_output=True, text=True, cwd=root, timeout=300)
    if not out.exists():
        print(p.stdout[-1500:], p.stderr[-3000:])
        return
    for t in sorted(json.loads(out.read_text())["testResults"], key=lambda t: t["name"]):
        name = names[re.search(r"/(m\d\d)/", t["name"])[1]]
        done = [a for a in t["assertionResults"] if a["status"] in ("passed", "failed")]
        bad = [a["title"][:80] for a in done if a["status"] == "failed"]
        note = t["message"][:200] if not done else ""
        print(f"{'caught  ' if bad or not done else 'SURVIVES'} | {name} | tests {len(done)} | {'; '.join(bad)}{note}", flush=True)


began = time.time()
{"media": media, "live": live, "script": script}[sys.argv[1]]()
print(f"{time.time() - began:.0f} s")
