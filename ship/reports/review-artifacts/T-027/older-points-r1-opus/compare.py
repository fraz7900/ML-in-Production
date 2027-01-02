"""Reviewer O: my probes on the base's three source files, then on the head with the repairs that I propose; puts everything back."""
from pathlib import Path
import re
import subprocess

from run import YAARIAN, jest

ROOT = Path(__file__).resolve().parents[2]
APP = YAARIAN / "apps/mobile"
BASE = "28ca1819d8e30b372a4bb7fd7beb86134a39e840"
CHAT, SIGNED, STORE = "src/screens/ChatScreen.tsx", "src/SignedInApp.tsx", "src/hooks/loaderStore.ts"
PROPOSED = [
    (CHAT, "      if (number > failedSend.current) setNotice(null);\n",
     "      if (number > failedSend.current) {\n        failedSend.current = 0;\n        setNotice(null);\n      }\n"),
    (CHAT, "    setNotice(null);\n    removeFriend(", "    failedSend.current = 0;\n    setNotice(null);\n    removeFriend("),
    (STORE, '          if (code === "not_found") this.update(', '          if (code === "not_found") this.refusedAsOld = false;\n          if (code === "not_found") this.update('),
]


def show(label: str, names: list[str]) -> None:
    _, out = jest(names)
    print("==", label)
    for line in out.splitlines():
        if re.search(r"^\s*(✓|✕) .*(O\d+:)|^\s*✕|^Tests:|SEEN|NO COUNT", line) and "console.info" not in line:
            print(line[:700])


originals = {name: (APP / name).read_text() for name in (CHAT, SIGNED, STORE)}
try:
    for name in originals:
        base = subprocess.run(["git", "show", f"{BASE}:projects/yaarian/apps/mobile/{name}"], cwd=ROOT, check=True, capture_output=True, text=True).stdout
        (APP / name).write_text(base)
    show("base", ["zz-older-o"])
    texts = dict(originals)
    for name, before, after in PROPOSED:
        assert texts[name].count(before) == 1, before
        texts[name] = texts[name].replace(before, after)
    for name, text in texts.items():
        (APP / name).write_text(text)
    show("head with the proposed repairs", ["zz-older-o", "zz-older-astra", "unfriend", "loaderStore"])
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
