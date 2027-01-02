"""Reviewer O: takes each repair out (or plants a near mistake) in the copy "head", runs the three test files of the slice, puts it back."""
from pathlib import Path
import re
import subprocess
import sys

SCRATCH = Path(__file__).resolve().parent
APP = SCRATCH / "head/apps/mobile"
JEST = SCRATCH.parents[1] / "projects/yaarian/node_modules/jest/bin/jest.js"
CHAT = "src/screens/ChatScreen.tsx"
SIGNED = "src/SignedInApp.tsx"
STORE = "src/viewmodel/unfriend.ts"
PROFILE = "src/screens/ProfileScreen.tsx"
ASKED = "src/viewmodel/askedRequests.ts"
TWO = '                <Notice text={historyLine} tone="error" />\n                <Notice text={notice === historyLine ? null : notice} tone="error" />\n'

FAULTS = [
    ("A: one line again", CHAT, TWO, '                <Notice text={historyLine ?? notice} tone="error" />\n'),
    ("A: the same words twice", CHAT, "notice === historyLine ? null : notice", "notice"),
    ("A: the line of the history goes with a send or an event", CHAT, "const historyLine = history.error ?? unread;", "const historyLine = history.error;"),
    ("A: the line of the history outlasts a good read", CHAT, "      setUnread(null);\n", ""),
    ("A: a good send leaves its line", CHAT, "      setDraft((current) => (current === draftAtSend ? \"\" : current));\n      setNotice(null);\n", "      setDraft((current) => (current === draftAtSend ? \"\" : current));\n"),
    ("471: the number is not kept", SIGNED, "about: chatWith, asked: friendsAsked.current });", "about: chatWith });"),
    ("471: the number is not asked for", SIGNED, " && friendsAnsweredAt.current > (said?.asked ?? 0))))", ")))"),
    ("471: the same number is enough", SIGNED, "friendsAnsweredAt.current > (said?.asked ?? 0))))", "friendsAnsweredAt.current >= (said?.asked ?? 0))))"),
    ("471: one too many", SIGNED, "about: chatWith, asked: friendsAsked.current });", "about: chatWith, asked: friendsAsked.current + 1 });"),
    ("491: said is not taken back", SIGNED, "    if (back !== undefined) unmarkRemovalSaid(removalKey, back.id);\n", "    void back; void unmarkRemovalSaid;\n"),
    ("491: said is taken back for a new friendship too", SIGNED, "    if (back !== undefined) unmarkRemovalSaid(removalKey, back.id);\n", "    void back; if (said?.about) unmarkRemovalSaid(removalKey, said.about.id);\n"),
    ("491: a new try keeps what an earlier one said", STORE, "tried: true, said: false, failure: null", "tried: true, said: before?.said ?? false, failure: null"),
    ("444: the conflict is not remembered", PROFILE, "        rememberConflict(askedKey, profile.accountId);\n", "        void rememberConflict;\n"),
    ("444: the conflict is not shown", PROFILE, "friendly || refusedAsked ?", "friendly ?"),
    ("444: a send or a good read leaves it", ASKED, "  setOf(bySession, api).add(id);\n  conflicted.get(api)?.delete(id);\n", "  setOf(bySession, api).add(id);\n"),
    ("444: a good empty read leaves it", ASKED, "  bySession.get(api)?.delete(id);\n  conflicted.get(api)?.delete(id);\n", "  bySession.get(api)?.delete(id);\n"),
    ("444: a sign-out leaves it", ASKED, "[bySession, inFlight, conflicted, doneAt", "[bySession, inFlight, doneAt"),
    ("472: the same number is enough", SIGNED, "    friendsAnsweredAt.current > (said?.asked ?? 0) && // asked for after the failure\n", "    friendsAnsweredAt.current >= (said?.asked ?? 0) &&\n"),
    ("481: a running mark is not started again", STORE, "if (overAt !== undefined) change(key, id, { overAt: 0 });", "if (overAt !== undefined && !removalsOf(key).get(id)?.running) change(key, id, { overAt: 0 });"),
    ("492: a friend is forgotten whatever was seen since", STORE, "if (canForgetFriend(key, friend, startedAt)) forgetFriend(key, friend);", "forgetFriend(key, friend);"),
]


PROBES = sys.argv[1:2] == ["probes"]
WANTED = sys.argv[2:] if PROBES else sys.argv[1:]


def run(*names: str) -> tuple[int, list[str], str]:
    files = [f"__tests__/{name}.test.ts" for name in names]
    done = subprocess.run(["node", str(JEST), "--maxWorkers=2", "--runTestsByPath", *files], cwd=APP, capture_output=True, text=True, timeout=400)
    out = done.stdout + done.stderr
    count = re.search(r"^Tests: .*", out, re.M)
    return done.returncode, list(dict.fromkeys(re.findall(r"^  ● (.+)$", out, re.M))), count.group(0) if count else "NO COUNT " + out[-600:]


originals = {name: (APP / name).read_text() for name in (CHAT, SIGNED, STORE, PROFILE, ASKED)}
try:
    for name, file, before, after in FAULTS:
        if not name.startswith(tuple(WANTED)):
            continue
        text = originals[file]
        if text.count(before) != 1:
            print("NOT PLANTED", text.count(before), name, flush=True)
            continue
        (APP / file).write_text(text.replace(before, after))
        own = "f9ProfileLines" if name.startswith("444") else "unfriendAskAgain" if name.startswith("492") else "unfriend"
        if PROBES:
            own = "probeProfile" if name.startswith("444") else "probeApp"
        code, red, count = run(own)
        if code == 0 and not PROBES:  # only what its own file lets through needs the others
            code, red, count = run(*[one for one in ("unfriend", "unfriendAskAgain", "f9ProfileLines") if one != own])
        print("SURVIVED" if code == 0 else "red     ", name, "|", count, "|", " ;; ".join(one.split(" › ")[-1][:70] for one in red[:4]), flush=True)
        (APP / file).write_text(text)
finally:
    for name, text in originals.items():
        (APP / name).write_text(text)
