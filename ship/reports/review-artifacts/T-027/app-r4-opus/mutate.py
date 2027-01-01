"""Reviewer O, round 4: plants one fault at a time in the copy head2, runs the two slice test files, puts it back.

With the word "repair": tries the repair for the finding of this round, with the slice, round 3 and round 4 tests.
"""
from pathlib import Path
import re
import subprocess
import sys

SCRATCH = Path(__file__).resolve().parent
APP = SCRATCH / "head2/apps/mobile"
JEST = SCRATCH.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
CHAT = "src/screens/ChatScreen.tsx"
SIGNED = "src/SignedInApp.tsx"
STORE = "src/viewmodel/unfriend.ts"
PROFILE = "src/screens/ProfileScreen.tsx"
SAME = "(item.id !== said?.about?.id || said?.text === removedText(item.friendHandle))"
TAKE = "    const asked = friendsAsked.current; // before the read below: only a list asked for after the failure counts\n"
NEWER = "    friendsAnsweredAt.current > (said?.asked ?? 0) && // asked for after the failure\n"
RESTART = "if (overAt !== undefined) change(key, id, { overAt: 0 });"

FAULTS = [
    ("the number is not asked for", SIGNED, NEWER, ""),
    ("the same number is enough", SIGNED, NEWER, NEWER.replace("> (", ">= (")),
    ("the number is not kept with the words", SIGNED, "about: friendship, asked });", "about: friendship });"),
    ("the number is taken one too late", SIGNED, "about: friendship, asked });", "about: friendship, asked: asked + 1 });"),
    ("the number is one too low", SIGNED, "about: friendship, asked });", "about: friendship, asked: asked - 1 });"),
    ("plain words stay beside the same friend", SIGNED, SAME, "item.id !== said?.about?.id"),
    ("'We don't know' goes beside the same friend too", SIGNED, SAME, "true"),
    ("the mark is not started again", SIGNED, "  useEffect(() => restartRemovalOver(removalKey), [removalKey]);\n", "  void restartRemovalOver;\n"),
    ("the mark is dropped at a new start", STORE, RESTART, "if (overAt !== undefined) change(key, id, { overAt: undefined });"),
    ("only a settled mark starts again", STORE, RESTART, "if (overAt !== undefined && !removalsOf(key).get(id)?.running) change(key, id, { overAt: 0 });"),
    ("the read after a take-back is silent", CHAT, "if (wasKept.current && !keptOver && !seenOver) void reload();", "if (wasKept.current && !keptOver && !seenOver) void reload({ silent: true });"),
    ("no read after a take-back", CHAT, "if (wasKept.current && !keptOver && !seenOver) void reload();", ""),
    ("the friend is forgotten only by number", STORE, "    forgetFriend(key, friend);\n", "    if (canForgetAsked(key, friend, startedAt)) forgetFriend(key, friend);\n"),
    ("the friend is never forgotten", STORE, "    forgetFriend(key, friend);\n", "    void forgetFriend;\n"),
    ("the asked request is forgotten with a cutoff of 1", STORE, "canForgetAsked(key, friend, startedAt)", "canForgetAsked(key, friend, 1)"),
    ("the asked request is always forgotten", STORE, "if (canForgetAsked(key, friend, startedAt)) forgetAsked", "forgetAsked"),
    ("a full list counts too", SIGNED, "friends.data.items.length < MAX_LIST_ITEMS && !friends.data.items.some((item) => item.id === failedFor.id)", "!friends.data.items.some((item) => item.id === failedFor.id)"),
    ("the plain words are not marked as said", SIGNED, "    markRemovalSaid(removalKey, failedFor.id);\n", ""),
    ("Send is off for a chat with any removal", CHAT, "if (text === null || closed.current) return;", "if (text === null || closed.current || removal !== undefined) return;"),
    ("447: no read for a listed person", PROFILE, "      session?.reload();\n", "      if (!session?.items?.some((friend) => friend.friend === profile.accountId)) session?.reload();\n"),
    ("447: two reads for a listed person", PROFILE, "      session?.reload();\n", "      session?.reload();\n      if (session?.items?.some((friend) => friend.friend === profile.accountId)) session?.reload();\n"),
    ("447: a read at every return", PROFILE, "    setAcceptedRead(acceptedNow ? readSeq : 0);\n", "    if (acceptedNow && acceptedRead > 0) friendsRef.current?.reload();\n    setAcceptedRead(acceptedNow ? readSeq : 0);\n"),
]
REPAIR = [
    ("the words of a closed chat carry the number too", SIGNED, "setSaid({ text: removedText(chatWith.friendHandle), about: chatWith });", "setSaid({ text: removedText(chatWith.friendHandle), about: chatWith, asked: friendsAsked.current });"),
    ("only a newer list takes them away", SIGNED, "said?.text === removedText(item.friendHandle))) === true;", "(said?.text === removedText(item.friendHandle) && friendsAnsweredAt.current > (said?.asked ?? 0)))) === true;"),
]


def run(*names: str) -> tuple[int, list[str], str]:
    files = [f"__tests__/{name}.test.ts" for name in names]
    done = subprocess.run(["node", str(JEST), "--maxWorkers=2", "--runTestsByPath", *files], cwd=APP, capture_output=True, text=True, timeout=400)
    out = done.stdout + done.stderr
    red = list(dict.fromkeys(re.findall(r"^  ● (.+)$", out, re.M)))
    count = re.search(r"^Tests: .*", out, re.M)
    return done.returncode, red, count.group(0) if count else "NO COUNT " + out[-600:]


def edit(path: Path, before: str, after: str) -> None:
    text = path.read_text()
    if text.count(before) != 1:
        raise SystemExit(f"found {text.count(before)} times: {before[:80]}")
    path.write_text(text.replace(before, after))


originals = {name: (APP / name).read_text() for name in (CHAT, SIGNED, STORE, PROFILE)}
try:
    if "repair" in sys.argv:
        for _, file, before, after in REPAIR:
            edit(APP / file, before, after)
        code, red, count = run("unfriend", "unfriendAskAgain", "r3Opus", "r3Astra", "zzProbe4O")
        print("repair", code, count)
        for name in red:
            print("  red:", name)
    else:
        for name, file, before, after in FAULTS:
            edit(APP / file, before, after)
            code, red, count = run("unfriend", "unfriendAskAgain")
            print("SURVIVED" if code == 0 else "red     ", name, "|", count, "|", " ;; ".join(one.split(" › ")[-1][:80] for one in red[:4]), flush=True)
            (APP / file).write_text(originals[file])
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
