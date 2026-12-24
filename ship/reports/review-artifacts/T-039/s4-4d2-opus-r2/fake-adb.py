#!/usr/bin/python3 -I
"""Reviewer's stand-in for adb. FAKE_MODE picks a behaviour; every start and end is written to FAKE_LOG."""
import json
import os
import signal
import sys
import time

mode = os.environ.get("FAKE_MODE", "good")
logfile = os.environ["FAKE_LOG"]
args = sys.argv[1:]
serial, words = args[1], args[2:]


def note(what):
    with open(logfile, "a") as out:
        out.write(f"{time.time():.3f} {os.getpid()} {what} {serial} {' '.join(words)}\n")


def out(text):
    sys.stdout.write(text)
    sys.stdout.flush()


DUMP = "\n".join([
    "- Actual mode = MODE_IN_COMMUNICATION",
    "  Active communication device: AudioDeviceAttributes: role:output type:earpiece addr:",
    "RecordActivityMonitor dump time: 1:00:00", "riid 7; active? true",
    "  session:9 -- source client=VOICE, dev=x -- uid:1 -- patch:2 -- pack:com.anonymous.yaarian -- f -- silenced:false -- e",
    "", "", ""])

note("begin")
if words[:2] == ["shell", "date"]:
    time.sleep(0.02)
    out(f"{time.time():.9f}\n")
elif words[:2] == ["shell", "pm"]:
    out("package:com.anonymous.yaarian uid:10234\n")
elif words[:3] == ["shell", "dumpsys", "audio"]:
    time.sleep(0.15)
    out(DUMP)
elif words[:2] == ["reverse", "--list"]:
    if mode == "reverse-hangs":
        time.sleep(600)
    port = os.environ.get("FAKE_PORT", "4000")
    out(f"UsbFfs tcp:3000 tcp:{port}\nUsbFfs tcp:8081 tcp:8081\nUsbFfs tcp:17880 tcp:17880\nUsbFfs tcp:17881 tcp:17881\n")
elif words[0] == "logcat":
    if mode == "logcat-fails":
        sys.stderr.write("logcat: Invalid -T\n")
        note("end")
        sys.exit(1)
    if mode == "logcat-stubborn":
        signal.signal(signal.SIGTERM, signal.SIG_IGN)
    start, n = time.time(), 0
    while True:
        n += 1
        if mode == "logcat-goes-deaf" and n > 5:
            time.sleep(600)
        line = {"v": 1, "n": n, "t": int((time.time() - start) * 1000), "k": "phase", "p": "ready", "c": None, "why": None}
        out(f"         {time.time():.6f} 10234  1234  1250 I ReactNativeJS: YHARNESS1 {json.dumps(line, separators=(',', ':'))}\n")
        time.sleep(0.5)
note("end")
