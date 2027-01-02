"""Reviewer O, round 2: plants one fault at a time in the scratch copy, runs the slice's test file, then my probes, and puts it back."""
from pathlib import Path
import re
import subprocess
import sys

SCRATCH = Path(__file__).resolve().parent
APP = SCRATCH / "head/apps/mobile"
JEST = SCRATCH.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
CHAT = "src/screens/ChatScreen.tsx"
SIGNED = "src/SignedInApp.tsx"
ASKED = "src/viewmodel/askedRequests.ts"
FILTER = " && friendsAnsweredAt.current > (closedAt.get(item.id) ?? -1)"
KEEP = "    if (chatWith !== null) setClosedAt((current) => new Map(current).set(chatWith.id, asked));\n"
SAY = "      setSaid({ text: removedText(chatWith.friendHandle), about: chatWith });\n"
REPLACED = "said?.text === removedText(item.friendHandle))) === true;\n"

FAULTS = [
    ("531: the repair out", SIGNED, [(FILTER, " && closedAt !== null")]),
    ("531: the same number is enough", SIGNED, [(FILTER, FILTER.replace(" > ", " >= "))]),
    ("517a: one too many", SIGNED, [(KEEP, KEEP.replace("asked)", "asked + 1)"))]),
    ("531: by the person, not by the friendship", SIGNED, [(FILTER, FILTER.replace("item.id", "item.friend as never")), (KEEP, KEEP.replace("chatWith.id", "chatWith.friend as never"))]),
    ("531: hidden for good", SIGNED, [(FILTER, " && !closedAt.has(item.id)")]),
    ("531: only after a removal of mine", SIGNED, [(KEEP, ""), (SAY, SAY + "  " + KEEP)]),
    ("531: only the last closed chat is kept", SIGNED, [(KEEP, KEEP.replace("(current) => new Map(current)", "new Map()"))]),
    ("471: the words go with no regard to the same row", SIGNED, [(" || said?.text === removedText(item.friendHandle)", "")]),
    ("516: the history's line outlasts a good read", CHAT, [("      setUnread(null);\n", "")]),
    ("534: a confirmed request stays a conflict", ASKED, [("  setOf(bySession, api).add(id);\n  conflicted.get(api)?.delete(id);\n", "  setOf(bySession, api).add(id);\n")]),
    # Not a fault: does the number that was taken out ever decide differently? Throws if so.
    ("asked: the old condition beside the new one", SIGNED, [
        (SAY, SAY.replace("about: chatWith }", "about: chatWith, asked }")),
        (REPLACED, REPLACED + "  const before = shownFriends.data?.items?.some((item) => item.friend === said?.about?.friend && (item.id !== said?.about?.id || (said?.text === removedText(item.friendHandle) && friendsAnsweredAt.current > (said?.asked ?? 0)))) === true;\n  if (before !== replaced) throw new Error(\"ASKED DIFFERS\");\n"),
    ]),
]


def run(*names: str) -> tuple[int, list[str], str]:
    files = [f"__tests__/{name}.test.ts" for name in names]
    done = subprocess.run(["node", str(JEST), "--maxWorkers=2", "--runTestsByPath", *files], cwd=APP, capture_output=True, text=True, timeout=400)
    out = done.stdout + done.stderr
    count = re.search(r"^Tests: .*", out, re.M)
    red = [one for one in dict.fromkeys(re.findall(r"^  ● (.+)$", out, re.M)) if "Console" not in one]
    return done.returncode, red, (count.group(0) if count else "NO COUNT " + out[-600:]) + (" ASKED DIFFERS" if "ASKED DIFFERS" in out else "")


# Control: the comparison above must be able to fire; with a number one too high it has to. Planted only when named.
WANTED = sys.argv[1:]
if WANTED == ["control"]:
    name, file, changes = FAULTS[-1]
    FAULTS = [("control: " + name, file, [(before, after.replace("about: chatWith, asked }", "about: chatWith, asked: asked + 1 }")) for before, after in changes])]

originals = {name: (APP / name).read_text() for name in (CHAT, SIGNED, ASKED)}
try:
    for name, file, changes in FAULTS:
        text = originals[file]
        if any(text.count(before) != 1 for before, _ in changes):
            print("NOT PLANTED", [text.count(before) for before, _ in changes], name, flush=True)
            continue
        for before, after in changes:
            text = text.replace(before, after)
        (APP / file).write_text(text)
        for label, names in (("slice ", ("unfriend", "f9ProfileLines")), ("probes", ("probeDelta", "probeRound1", "probeAstra", "unfriendAskAgain", "openChatGone") if name.startswith("asked") else ("probeDelta",))):
            code, red, count = run(*names)
            print("green" if code == 0 else "RED  ", label, name, "|", count, "|", " ;; ".join(one.split(" › ")[-1][:60] for one in red[:5]), flush=True)
        (APP / file).write_text(originals[file])
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
