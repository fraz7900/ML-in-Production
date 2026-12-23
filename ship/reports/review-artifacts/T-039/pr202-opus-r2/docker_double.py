#!/usr/bin/env python3
"""Docker double, round 2. A container is a JSON file <FAKE_DIR>/c/<id>. Failure modes come from FAKE_*.

It writes only below FAKE_DIR, which must lie inside a folder that holds the marker file `.probe-scratch`.
"""
import json
import os
import pathlib
import signal
import sys
import time

F = pathlib.Path(os.environ["FAKE_DIR"]).resolve()
if not any((p / ".probe-scratch").is_file() for p in F.parents):
    sys.exit("double: FAKE_DIR is not inside the probe's scratch folder")
CFG = '{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
E = os.environ.get
args = sys.argv[1:]
sub = args[0]
with (F / "trace").open("a") as t:
    t.write("docker " + " ".join(args) + "\n")


def load(cid):
    f = F / "c" / cid
    if not f.exists():
        sys.exit(f"Error: No such object: {cid}")
    return json.loads(f.read_text())


def save(cid, c):
    (F / "c" / cid).write_text(json.dumps(c))


def wait_for_signal():
    """Like the docker CLI: a signal ends it with exit 130, not with death by signal."""
    signal.signal(signal.SIGINT, lambda *_: os._exit(130))
    (F / "hanging").touch()
    time.sleep(5)


if E("FAKE_FAIL") == sub:
    sys.exit("Cannot connect to the Docker daemon at unix:///var/run/docker.sock.")
if E("FAKE_DIE") == sub:  # the container exits by itself just before this command is answered
    for f in (F / "c").iterdir():
        save(f.name, {**load(f.name), "running": False})
if E("FAKE_HANG") == sub:
    wait_for_signal()

if sub == "ps":
    want = dict(a.removeprefix("label=com.docker.compose.").split("=") for a in args if a.startswith("label="))
    for f in sorted((F / "c").iterdir()):
        c = load(f.name)
        if c["running"] and all(c[k] == v for k, v in want.items()):
            print(f.name)
elif sub == "compose":
    cid = E("FAKE_CID")
    if E("FAKE_SLOW_UP"):
        (F / "hanging").touch()
        time.sleep(float(E("FAKE_SLOW_UP")))
    new = {"project": "yaarian-phone-test", "service": "livekit", "cfg": CFG}
    old = load(cid) if (F / "c" / cid).exists() else new  # --no-recreate keeps the old container
    save(cid, {**old, "running": True, "health": "healthy"})
    if E("FAKE_HANG_AFTER_UP"):
        wait_for_signal()
elif sub == "inspect":
    c, fmt = load(args[3]), args[2]
    if "compose.project" in fmt:
        print(c["project"])
    elif "compose.service" in fmt:
        print(c["service"])
    elif "State.Health" in fmt:
        print(str(c["running"]).lower(), c["health"])
    elif "StartedAt" in fmt:
        print("2026-12-23T05:30:00Z")
    elif "Config.Env" in fmt:
        print("LIVEKIT_CONFIG=" + c["cfg"])
    else:
        sys.exit(99)
elif sub == "port":
    if load(args[1])["running"]:
        print("7880/tcp -> 127.0.0.1:17880\n17881/tcp -> 127.0.0.1:17881")
elif sub == "logs":
    load(args[-1])
    print("started")
elif sub == "stop":
    save(args[1], {**load(args[1]), "running": False})
else:
    sys.exit(98)
