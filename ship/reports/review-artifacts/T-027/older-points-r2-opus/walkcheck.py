"""Reviewer O, round 2: my walk (D1) at the head, then with the repair of 576 out: it must go red then. Puts the code back."""
import re

from run import YAARIAN, jest

CHAT = YAARIAN / "apps/mobile/src/screens/ChatScreen.tsx"
GOOD = "setNotice((current) => (current !== null && number > current.send ? null : current));"
BAD = "setNotice((current) => ({ text: messageFor(failure), send: Math.max(current?.send ?? 0, number) }));"
CHANGES = [
    ("  const sends = useRef(0);\n", "  const sends = useRef(0);\n  const failedSend = useRef(0);\n"),
    (GOOD, "if (number > failedSend.current) setNotice(null);"),
    (BAD, "failedSend.current = Math.max(failedSend.current, number);\n      setNotice({ text: messageFor(failure), send: number });"),
]


def show(label: str, out: str) -> None:
    for text in re.findall(r"SEEN D1.*|^Tests: .*", out, re.M):
        print(label, text[:900], flush=True)


original = CHAT.read_text()
planted = original
for before, after in CHANGES:
    assert planted.count(before) == 1, before
    planted = planted.replace(before, after)
show("head      ", jest(["zz-older-delta"])[1])
try:
    CHAT.write_text(planted)
    show("repair out", jest(["zz-older-delta"])[1])
finally:
    CHAT.write_text(original)
