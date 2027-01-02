"""Reviewer O, round 2: plants one fault at a time, runs the slice's two test files, and puts the code back."""
from pathlib import Path
import re

from run import YAARIAN, jest

APP = YAARIAN / "apps/mobile"
CHAT, SIGNED, STORE = "src/screens/ChatScreen.tsx", "src/SignedInApp.tsx", "src/hooks/loaderStore.ts"
MAX = "send: Math.max(current?.send ?? 0, number)"
GOOD = "setNotice((current) => (current !== null && number > current.send ? null : current));"
SILENT = '            this.refusedAsOld = false;\n            this.update({ errorCode: "not_found", loading: false });'
SHOWN = "if (removal.said && shownFriends.data?.items"
REF = [
    ("  const sends = useRef(0);\n", "  const sends = useRef(0);\n  const failedSend = useRef(0);\n"),
    (GOOD, "if (number > failedSend.current) setNotice(null);"),
    (f"setNotice((current) => ({{ text: messageFor(failure), {MAX} }}));",
     "failedSend.current = Math.max(failedSend.current, number);\n      setNotice({ text: messageFor(failure), send: number });"),
]

FAULTS = [
    ("576: the repair out (the ref of round 1)", CHAT, REF),
    ("576: a good send always takes the line", CHAT, [(GOOD, "setNotice(null);")]),
    ("576: no good send takes the line", CHAT, [(GOOD, "")]),
    ("576: a late older failure lowers the number", CHAT, [(MAX, "send: number")]),
    ("576: an older failure does not take the line", CHAT, [(f"({{ text: messageFor(failure), {MAX} }})", f"(current !== null && current.send > number ? current : {{ text: messageFor(failure), {MAX} }})")]),
    ("577: the repair out", STORE, [(SILENT, SILENT.replace("            this.refusedAsOld = false;\n", ""))]),
    ("577: every silent failure ends it", STORE, [("} else this.update({ loading: false });", "} else { this.refusedAsOld = false; this.update({ loading: false }); }")]),
    ("568: the unfiltered list", SIGNED, [(SHOWN, SHOWN.replace("shownFriends.data", "friends.data"))]),
]

originals = {name: (APP / name).read_text() for name in (CHAT, SIGNED, STORE)}
try:
    for name, file, changes in FAULTS:
        text = originals[file]
        missing = [before for before, _ in changes if text.count(before) != 1]
        if missing:
            print("NOT PLANTED", name, missing, flush=True)
            continue
        for before, after in changes:
            text = text.replace(before, after)
        (APP / file).write_text(text)
        code, out = jest(["unfriend", "loaderStore"])
        mine = jest(["zz-older-delta"])[1] if "the repair out" in name else ""
        (APP / file).write_text(originals[file])
        if mine:
            print("      my cases:", re.search(r"^Tests: .*", mine, re.M).group(0), flush=True)
        red = list(dict.fromkeys(one.split(" › ")[-1][:90] for one in re.findall(r"^  ● (.+)$", out, re.M) if "onsole" not in one))
        count = re.search(r"^Tests: .*", out, re.M)
        print("green" if code == 0 else "RED  ", name, "|", count.group(0) if count else "NO COUNT " + out[-400:], "|", " ;; ".join(red), flush=True)
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
