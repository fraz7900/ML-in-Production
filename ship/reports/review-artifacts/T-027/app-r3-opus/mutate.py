"""Reviewer O, round 3: plants one fault at a time (or tries the repairs, with the word "repairs") in the copy head2, runs tests, puts it back."""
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

FAULTS = [
    ("kept in the screen only", CHAT, "const keptOver = removal?.overAt !== undefined;", "const keptOver = false;"),
    ("over is latched for good, as before", CHAT, "closed.current = over;", "if (over) closed.current = true;"),
    ("no read after a take-back", CHAT, "if (wasKept.current && !keptOver && !seenOver) void reload({ silent: true });", ""),
    ("marked with number 0", CHAT, "markRemovalOver(removals, friendship.id, readsAsked());", "markRemovalOver(removals, friendship.id, 0);"),
    ("never taken back", SIGNED, "unmarkRemovalOver(removalKey, id);\n", "void unmarkRemovalOver;\n"),
    ("any list takes it back", SIGNED, "friendsAnsweredAt.current > overAt && ", ""),
    ("382: words not marked as said", SIGNED, "    markRemovalSaid(removalKey, failedFor.id);\n", ""),
    ("382: a full list counts too", SIGNED, "friends.data?.items !== undefined && friends.data.items.length < MAX_LIST_ITEMS && !friends.data.items.some((item) => item.id === failedFor.id)", "friends.data?.items !== undefined && !friends.data.items.some((item) => item.id === failedFor.id)"),
    ("late success forgets the asked request", STORE, "if (canForgetAsked(key, friend, startedAt)) forgetAsked", "forgetAsked"),
    ("success never forgets the asked request", STORE, "if (canForgetAsked(key, friend, startedAt)) forgetAsked(key, friend);", ""),
    ("success never forgets the friend", STORE, "if (canForgetFriend(key, friend, startedAt)) forgetFriend(key, friend);", ""),
    ("number of the first accepted request only", PROFILE, "else if (acceptedSeen.current?.id !== newest.id) {", "else if (acceptedSeen.current === null) {"),
    ("oldest accepted instead of newest", PROFILE, "Date.parse(b.createdAt) - Date.parse(a.createdAt))[0]", "Date.parse(a.createdAt) - Date.parse(b.createdAt))[0]"),
    ("no read for a listed person", PROFILE, "      session?.reload();\n", "      if (!session?.items?.some((friend) => friend.friend === profile.accountId)) session?.reload();\n"),
    ("a read each time", PROFILE, "    setAcceptedRead(acceptedNow ? readSeq : 0);\n", "    if (acceptedNow) friendsRef.current?.reload();\n    setAcceptedRead(acceptedNow ? readSeq : 0);\n"),
    ("kept requests not shown again", PROFILE, "else show(lastRead.current.items, lastRead.current.readSeq, false, true);", "else { setAcceptedRead(0); forgetFriend(askedKey, profile.accountId); }"),
    ("friend not forgotten from the kept list", PROFILE, "(again || canForgetFriend(askedKey, profile.accountId, readSeq))", "canForgetFriend(askedKey, profile.accountId, readSeq)"),
    ("no date rule", PROFILE, "Date.parse(r.createdAt) <= Date.parse(removal.since)", "false"),
]
REPAIRS = [
    ("431: a mark from an earlier app counts from 0", SIGNED, "  // A list asked for after a chat learned it was over, and holding it, takes that back.\n",
     "  useEffect(() => {\n    for (const [id, { overAt, running }] of removalsOf(removalKey)) if (overAt !== undefined) restartRemovalOver(removalKey, id);\n  }, [removalKey]);\n  // A list asked for after a chat learned it was over, and holding it, takes that back.\n"),
    ("431: helper import", SIGNED, "unmarkRemovalOver, type RemovalOutcome", "unmarkRemovalOver, restartRemovalOver, type RemovalOutcome"),
    ("431: helper", STORE, "/** A newer list holds the friendship: it was not over for good. */", "/** The app was built again and numbers its reads from 1. */\nexport const restartRemovalOver = (key: object, id: FriendshipId): void => change(key, id, { overAt: 0 });\n/** A newer list holds the friendship: it was not over for good. */"),
    ("432: read aloud when it fails", CHAT, "if (wasKept.current && !keptOver && !seenOver) void reload({ silent: true });", "if (wasKept.current && !keptOver && !seenOver) void reload();"),
    ("433: keep the number", SIGNED, "useState<{ text: string; about?: Friendship } | null>(null);", "useState<{ text: string; about?: Friendship; asked?: number } | null>(null);"),
    ("433: number at the failure", SIGNED, "setSaid({ text: entry.failure, about: friendship });", "setSaid({ text: entry.failure, about: friendship, asked: outcome === \"unknown\" ? friendsAsked.current - 1 : friendsAsked.current });"),
    ("433: only a newer list", SIGNED, "const endedAfterAll = failedFor !== undefined && ", "const endedAfterAll = failedFor !== undefined && friendsAnsweredAt.current > (said?.asked ?? 0) && "),
    ("433: not beside the same friend", SIGNED, "item.friend === said?.about?.friend && item.id !== said?.about?.id) === true;", "item.friend === said?.about?.friend && (item.id !== said?.about?.id || said?.text === removedText(item.friendHandle))) === true;"),
    ("434: the friend is always forgotten", STORE, "if (canForgetFriend(key, friend, startedAt)) forgetFriend(key, friend);", "forgetFriend(key, friend);"),
]


def run(*names):
    files = [f"__tests__/{name}.test.ts" for name in names]
    done = subprocess.run(["node", str(JEST), "--maxWorkers=2", "--runTestsByPath", *files], cwd=APP, capture_output=True, text=True, timeout=400)
    out = done.stdout + done.stderr
    red = list(dict.fromkeys(re.findall(r"^  ● (.+)$", out, re.M)))
    count = re.search(r"^Tests: .*", out, re.M)
    return done.returncode, red, count.group(0) if count else "NO COUNT " + out[-600:]


def edit(path, before, after):
    text = path.read_text()
    if text.count(before) != 1:
        raise SystemExit(f"found {text.count(before)} times: {before[:70]}")
    path.write_text(text.replace(before, after))


originals = {name: (APP / name).read_text() for name in (CHAT, SIGNED, STORE, PROFILE)}
try:
    if "repairs" in sys.argv:
        for _, file, before, after in REPAIRS:
            edit(APP / file, before, after)
        code, red, count = run("zzProbe3O", "unfriend", "unfriendAskAgain", "r2Opus", "r2AstraExtra", "r2AstraSession", "r2AstraChat", "f5App", "f5bApp", "f5cApp", "f9ProfileLines")
        print("repairs", code, count)
        for name in red:
            print("  red:", name)
    else:
        for name, file, before, after in FAULTS:
            edit(APP / file, before, after)
            code, red, count = run("unfriend", "unfriendAskAgain")
            print("SURVIVED" if code == 0 else "red     ", name, "|", count, "|", " ;; ".join(one.split(" › ")[-1][:90] for one in red[:4]))
            (APP / file).write_text(originals[file])
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
