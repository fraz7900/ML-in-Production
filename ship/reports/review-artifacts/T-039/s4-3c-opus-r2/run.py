#!/usr/bin/env python3
"""Second review of S4.3c. Run from the repository root:
  python3 data/s43c-opus-r2/run.py strict   live flow of base, be038114 and HEAD with the stricter double
  python3 data/s43c-opus-r2/run.py broken   broken copies against the PR's own test file
Writes only below data/s43c-opus-r2/work. No Docker, no LiveKit."""
import json, os, re, shutil, subprocess as sp, sys, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

H = Path(__file__).resolve().parent
R = H.parents[1]
Y = R / "projects/yaarian"
W = H / "work"
STRICT = "if (strictAudioTransport && (entry.bytes > 0n || entry.packets > 0n)) {"
CALL = "    const lines = await verifyPostToneStats(\n      results,\n"
READ = "      () => Promise.all([rooms[0].getRtcStats(), rooms[1].getRtcStats()]),\n"
TIMER = "  const timer = setTimeout(() => { void reader.cancel().catch(() => undefined); }, 5_000);"
SEND = "      sendAudio(sources[0]!, tones[0]), sendAudio(sources[1]!, tones[1]),\n"
MEDIA = {
    "control": [],
    "228 live flow passes an empty list": [(CALL, CALL.replace("results,", "[],"))],
    "228 same, and empty list allowed": [(CALL, CALL.replace("results,", "[],")), ("results.length > 0 && ", "")],
    "228 empty list allowed only": [("results.length > 0 && ", "")],
    "228 verdict gone from verifyPostToneStats": [("  assertTonesHeard(results);\n", "")],
    "228 live flow passes only the senders": [(CALL, CALL.replace("results,", "results.slice(2),"))],
    "228 live flow passes only the first receiver": [(CALL, CALL.replace("results,", "results.slice(0, 1),"))],
    "228 lines never printed": [("      console.log(line);\n", "")],
    "761 second look before the verdict": [(CALL, "    const early = await Promise.all([rooms[0].getRtcStats(), rooms[1].getRtcStats()]);\n" + CALL), (READ, "      async () => early,\n")],
    "761 order swapped inside the function": [("  assertTonesHeard(results);\n", ""), ("  const statsAfter = await readStatsAfter();\n", "  const statsAfter = await readStatsAfter();\n  assertTonesHeard(results);\n")],
    "exit code 2 turned into 1": [("=== audioFailure ? 2 : 1", "=== audioFailure ? 1 : 1")],
    "any frame counts as tone": [("return amplitude >= 1_000 &&", "return true || amplitude >= 1_000 &&")],
    "receiver has no time limit": [(TIMER, "  const timer = undefined;")],
    "nothing is sent": [(SEND, "")],
    "763 received audio on unchecked transport tolerated": [(STRICT, STRICT.replace("strictAudioTransport &&", 'strictAudioTransport && entry.kind === "outboundRtp" &&'))],
    "763 sent audio on empty side tolerated": [('if (entry.stats.case === "outboundRtp" && entry.stats.value.stream?.kind === "audio") {\n      return', "if (false) {\n      return")],
    "763 zero entries refused": [(STRICT, "if (strictAudioTransport) {")],
}


def show(rev):
    return sp.run(["git", "show", f"{rev}:projects/yaarian/scripts/e2e-media.ts"], capture_output=True, text=True, cwd=R, check=True).stdout


def mutate(text, changes):
    for a, b in changes:
        assert text.count(a) == 1, (text.count(a), a)
        text = text.replace(a, b)
    return text


def slug(name):
    return re.sub(r"\W+", "-", name)


def broken():
    source = (Y / "scripts/e2e-media.ts").read_text()

    def one(item):
        name, changes = item
        d = W / "broken" / slug(name)
        (d / "scripts/test-support/fake-rtc").mkdir(parents=True, exist_ok=True)
        if not (d / "node_modules").exists():
            (d / "node_modules").symlink_to(Y / "node_modules")
        (d / "package.json").write_text('{"type":"module"}')
        (d / "scripts/e2e-media.ts").write_text(mutate(source, changes))
        shutil.copy(Y / "scripts/e2e-media-tcp.test.ts", d / "scripts")
        shutil.copy(Y / "scripts/test-support/fake-rtc/index.js", d / "scripts/test-support/fake-rtc")
        p = sp.run([Y / "node_modules/.bin/tsx", "--test", "--test-reporter=tap", d / "scripts/e2e-media-tcp.test.ts"], capture_output=True, text=True, cwd=d, timeout=60)
        ran = re.search(r"^# tests (\d+)", p.stdout, re.M)
        bad = re.findall(r"^not ok \d+ - (.*)$", p.stdout, re.M)
        return name, p.returncode, ran and ran[1], [b[:70] for b in bad]

    with ThreadPoolExecutor(2) as ex:
        for name, code, ran, bad in ex.map(one, MEDIA.items()):
            print(f"{'SURVIVES' if code == 0 else 'caught  '} | {name} | tests {ran} | {'; '.join(bad)}", flush=True)


def strict():
    parent = ("const {fork}=require('node:child_process');const c=fork(process.argv[1],{execArgv:['--import',process.argv[2]],"
              "stdio:['ignore','inherit','inherit','ipc']});const ids=['a','b'];"
              "c.send({callId:'room',peers:ids.map((id,index)=>({identity:id,name:id,access:{serverUrl:'ws://localhost:7880',token:JSON.stringify({name:'room',peers:ids,index})}}))});"
              "c.on('close',(code)=>console.log('EXIT '+code));")
    jobs = []
    for name, rev in (("base", "50b8f35e"), ("before pass", "be038114"), ("HEAD", "HEAD")):
        d = W / "strict" / slug(name)
        m = d / "node_modules/@livekit/rtc-node"
        m.mkdir(parents=True, exist_ok=True)
        (d / "package.json").write_text('{"type":"module"}')
        (d / "e2e-media.ts").write_text(show(rev))
        shutil.copy(H / "strict-rtc/index.js", m)
        (m / "package.json").write_text(json.dumps({"name": "@livekit/rtc-node", "type": "module", "exports": "./index.js"}))
        jobs += [(name, d, mode, port) for mode in ("good", "silent", "oneway", "stall", "eos", "reconnecting", "dropafter", "statserror") for port in ("17881", "")]

    def one(job):
        name, d, mode, port = job
        env = {**os.environ, "STRICT_CASE": mode, "E2E_EXPECT_TCP_PORT": port}
        if name == "HEAD" and port:
            env["STRICT_LOG"] = "1"
        began = time.time()
        p = sp.run(["node", "-e", parent, str(d / "e2e-media.ts"), (Y / "node_modules/tsx/dist/loader.mjs").as_uri()], capture_output=True, text=True, env=env, timeout=40)
        out = p.stdout + p.stderr
        code = re.search(r"EXIT (\w+)", out)
        calls = " > ".join(re.findall(r"^CALL (.*)$", out, re.M))
        rest = " / ".join(x for x in out.splitlines() if x and not x.startswith(("CALL ", "EXIT ")))
        return f"{name} | {mode} | {'TCP' if port else 'plain'} | exit {code and code[1]} | {time.time() - began:.1f} s | {rest[:230]}" + (f"\n      {calls}" if calls else "")

    with ThreadPoolExecutor(2) as ex:
        for line in ex.map(one, jobs):
            print(line, flush=True)


began = time.time()
{"strict": strict, "broken": broken}[sys.argv[1]]()
print(f"{time.time() - began:.0f} s")
