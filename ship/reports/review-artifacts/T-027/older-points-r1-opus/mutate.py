"""Reviewer O: plants one fault at a time in the worktree, runs the slice's two test files, and puts it back."""
from pathlib import Path
import re

from run import YAARIAN, jest

APP = YAARIAN / "apps/mobile"
CHAT, SIGNED, STORE = "src/screens/ChatScreen.tsx", "src/SignedInApp.tsx", "src/hooks/loaderStore.ts"
KEEP = "    setClosedAt((current) => new Map(current).set(failedFor.id, asked));\n"
GONE = "    if (chatWith !== null) setClosedAt((current) => new Map(current).set(chatWith.id, asked));\n"
SHOWN = "      if (removal.said && shownFriends.data?.items?.some((item) => item.id === id)) unmarkRemovalSaid(removalKey, id);\n"
DISPOSE = "    this.pendingError = null;\n    this.refusedAsOld = false;\n  };"
GOOD = "        this.pendingError = null;\n        this.refusedAsOld = false;\n"

FAULTS = [
    ("533: the repair out", CHAT, "if (number > failedSend.current) setNotice(null);", "setNotice(null);"),
    ("533: a late older failure lowers the number", CHAT, "Math.max(failedSend.current, number)", "number"),
    ("533: no good send takes the line", CHAT, "if (number > failedSend.current) setNotice(null);", ""),
    ("535: the repair out", SIGNED, KEEP, ""),
    ("535: hidden for a newer list too", SIGNED, KEEP, KEEP.replace("asked)", "asked + 1)")),
    ("535: one too few", SIGNED, KEEP, KEEP.replace("asked)", "asked - 1)")),
    ("537: the repair out", SIGNED, SHOWN, ""),
    ("537: by the person, not by the friendship", SIGNED, SHOWN, SHOWN.replace("item.id === id", "item.friend === removal.friend")),
    ("537: the unfiltered list", SIGNED, SHOWN, SHOWN.replace("shownFriends.data", "friends.data")),
    ("537: closedAt not in the dependencies", SIGNED, "[friends.data, removals, closedAt]", "[friends.data, removals]"),
    ("536: the repair out", STORE, "if (this.refusedAsOld) this.reload();", 'if (this.snapshot.errorCode === "client_too_old") this.reload();'),
    ("536: a good answer does not end it", STORE, GOOD, "        this.pendingError = null;\n"),
    ("536: dispose does not end it", STORE, DISPOSE, "    this.pendingError = null;\n  };"),
    ("536: another shown error does not end it", STORE, 'this.refusedAsOld = shown.errorCode === "client_too_old";', 'if (shown.errorCode === "client_too_old") this.refusedAsOld = true;'),
    ("546: the row of a closed chat is not held back", SIGNED, GONE, ""),
    ("546: only after a removal of mine", SIGNED, GONE, GONE.replace("chatWith !== null", "chatWith !== null && removalsOf(removalKey).get(chatWith.id)?.tried === true")),
    ("546: only the last closed chat is kept", SIGNED, GONE, GONE.replace("(current) => new Map(current)", "new Map()")),
]

originals = {name: (APP / name).read_text() for name in (CHAT, SIGNED, STORE)}
try:
    for name, file, before, after in FAULTS:
        text = originals[file]
        if text.count(before) != 1:
            print("NOT PLANTED", text.count(before), name, flush=True)
            continue
        (APP / file).write_text(text.replace(before, after))
        code, out = jest(["unfriend", "loaderStore"])
        (APP / file).write_text(text)
        red = list(dict.fromkeys(one.split(" › ")[-1][:70] for one in re.findall(r"^  ● (.+)$", out, re.M) if "onsole" not in one))
        count = re.search(r"^Tests: .*", out, re.M)
        print("green" if code == 0 else "RED  ", name, "|", count.group(0) if count else "NO COUNT " + out[-400:], "|", " ;; ".join(red), flush=True)
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
